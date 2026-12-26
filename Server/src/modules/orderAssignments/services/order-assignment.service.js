import OrderAssignment from "../models/order-assignment.model.js";
import Order from "../../orders/models/order.model.js";
import User from "../../users/models/user.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { createNotification } from "../../notifications/notification.service.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../../orders/order.constants.js";
import { OrderRuleError } from "../../orders/order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../../orders/order-permissions.js";
import { transitionOrder } from "../../orders/services/order-transition.service.js";

const DESIGN_STAGES = [S.REQUESTED, S.IN_DESIGN, S.PROOF_SENT, S.CHANGES_REQUESTED];
const fail = (message, code, status) => new OrderRuleError(message, code, status);
const notFound = () => fail("Order not found.", "ORDER_NOT_FOUND", 404);

const assertManager = (actor) => {
  const roles = normalizeRoles(actor?.roles);
  if (!roles.includes("secretary") && !roles.includes("admin")) {
    throw fail("Only the Secretary or Admin can assign jobs.", "ASSIGNMENT_FORBIDDEN", 403);
  }
};

const findOrder = async (orderId, actor) => {
  if (!looksLikeObjectId(orderId)) throw notFound();
  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).lean();
  if (!order || order.status === S.DRAFT) throw notFound();
  return order;
};

// Orders this person is actively assigned to, for roles they still hold.
export const getAssignedOrderIds = async (actor) => {
  if (!looksLikeObjectId(actor?.id) || !looksLikeObjectId(actor?.businessId)) return [];
  const rows = await OrderAssignment.find({
    businessId: actor.businessId,
    staffId: actor.id,
    role: { $in: normalizeRoles(actor.roles) },
    endedAt: null,
  }).select("orderId").lean();
  return rows.map((row) => String(row.orderId));
};

// Used by the file-access rules.
export const isAssigned = async ({ user, orderId, role }) =>
  Boolean(
    await OrderAssignment.exists({
      businessId: user.businessId,
      staffId: user.id,
      orderId,
      role,
      endedAt: null,
    })
  );

export const getAssignmentOptions = async ({ actor, orderId }) => {
  assertManager(actor);
  const order = await findOrder(orderId, actor);
  const [current, designers] = await Promise.all([
    OrderAssignment.findOne({ orderId: order._id, role: "designer", endedAt: null }).lean(),
    User.find({ businessId: actor.businessId, isActive: true, roles: "designer" })
      .select("name").sort({ name: 1 }).lean(),
  ]);
  return {
    designerId: current ? String(current.staffId) : null,
    designers: designers.map((d) => ({ id: String(d._id), name: d.name })),
  };
};

export const assignStaff = async ({ actor, orderId, staffId, role }) => {
  assertManager(actor);
  // Operators come after confirmed payment, riders when delivery is ready.
  if (role !== "designer") {
    throw fail("Only designers can be assigned at this stage.", "ASSIGNMENT_STAGE", 409);
  }
  const order = await findOrder(orderId, actor);
  if (!DESIGN_STAGES.includes(order.status)) {
    throw fail("This order is not at a design stage.", "ASSIGNMENT_STAGE", 409);
  }
  const staff = looksLikeObjectId(staffId)
    ? await User.findOne({ _id: staffId, businessId: actor.businessId, isActive: true, roles: role })
    : null;
  if (!staff) throw fail("Choose an active designer.", "ASSIGNEE_INVALID", 400);

  try {
    return await runInTransaction(async (session) => {
      const current = await OrderAssignment.findOne({ orderId: order._id, role, endedAt: null }).session(session);
      if (current && String(current.staffId) === String(staff._id)) return { changed: false };
      if (current) {
        current.endedAt = new Date();
        await current.save({ session });
      }
      await OrderAssignment.create(
        [{ businessId: actor.businessId, orderId: order._id, staffId: staff._id, role, assignedBy: actor.id }],
        { session }
      );
      await recordAudit({
        actor,
        businessId: order.businessId,
        action: AUDIT_ACTIONS.ORDER_ASSIGNED,
        targetType: "Order",
        targetId: order._id,
        changes: { role, from: current ? String(current.staffId) : null, to: String(staff._id) },
        reason: "Job assigned",
        session,
      });
      await createNotification({
        userId: staff._id,
        businessId: order.businessId,
        type: NOTIFICATION_TYPES.ORDER_ASSIGNED,
        title: "New job assigned",
        message: `You have been assigned to order ${order.orderNumber}.`,
        link: `/orders/${order._id}`,
        session,
      });
      return { changed: true };
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw fail("This order was just assigned by someone else. Reload it.", "ASSIGNMENT_CONFLICT", 409);
    }
    throw error;
  }
};

// Only the assigned designer (or the Admin) may start design work.
export const startDesign = async ({ actor, orderId }) => {
  const order = await findOrder(orderId, actor);
  const isAdmin = normalizeRoles(actor.roles).includes("admin");
  if (!isAdmin && !(await isAssigned({ user: actor, orderId: order._id, role: "designer" }))) {
    throw notFound();
  }
  return transitionOrder({ orderId, actor, toStatus: S.IN_DESIGN });
};
