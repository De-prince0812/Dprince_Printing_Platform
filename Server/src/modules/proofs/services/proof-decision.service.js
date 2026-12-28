import ProofApproval from "../models/proof-approval.model.js";
import File from "../../files/models/file.model.js";
import Order from "../../orders/models/order.model.js";
import OrderStatusHistory from "../../orders/models/order-status-history.model.js";
import OrderAssignment from "../../orderAssignments/models/order-assignment.model.js";
import User from "../../users/models/user.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { createNotification } from "../../notifications/notification.service.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../../orders/order.constants.js";
import { OrderRuleError } from "../../orders/order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../../orders/order-permissions.js";
import { isOrderOwner } from "../../orders/order-access.js";

const fail = (message, code, status) => new OrderRuleError(message, code, status);
const notFound = () => fail("Order not found.", "ORDER_NOT_FOUND", 404);

export const decideProof = async ({ actor, orderId, proofId, input = {} }) => {
  if (!looksLikeObjectId(orderId) || !looksLikeObjectId(proofId)) throw notFound();

  const decision = input.decision;
  if (!["approved", "changes_requested"].includes(decision)) {
    throw fail("Choose approve or request changes.", "DECISION_INVALID", 400);
  }
  const approved = decision === "approved";
  const reason = !approved && typeof input.reason === "string" ? input.reason.trim() : "";
  if (!approved && (reason.length < 3 || reason.length > 500)) {
    throw fail("Explain the changes needed (3 to 500 characters).", "REASON_REQUIRED", 400);
  }
  if (approved && input.confirmed !== true) {
    throw fail("Confirm that this design is approved for printing.", "CONFIRMATION_REQUIRED", 400);
  }

  return runInTransaction(async (session) => {
    const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).session(session);
    if (!order) throw notFound();

    // Account customers decide online themselves. Walk-ins decide in person
    // and ONLY the Secretary records it. Nobody else, including the Admin.
    const inPerson =
      order.customerType === "walk_in" && normalizeRoles(actor.roles).includes("secretary");
    if (!inPerson && !isOrderOwner(order, actor)) throw notFound();

    if (order.status !== S.PROOF_SENT) {
      throw fail("This order is not waiting for a proof decision.", "DECISION_STAGE", 409);
    }
    const latest = await File.findOne({ orderId: order._id, category: "proof" })
      .sort({ versionNumber: -1 }).session(session);
    if (!latest || String(latest._id) !== String(proofId)) {
      throw fail("A newer proof exists. Reload and review it.", "PROOF_OUTDATED", 409);
    }

    const [record] = await ProofApproval.create(
      [{
        businessId: order.businessId,
        orderId: order._id,
        proofFileId: latest._id,
        proofVersion: latest.versionNumber,
        decision,
        method: inPerson ? "in_person" : "online",
        customerId: order.customerId,
        customerName: order.customerName,
        reason,
        recordedBy: actor.id,
      }],
      { session }
    );

    // Approval locks the exact file the customer saw.
    if (approved) {
      latest.set({
        category: "approved_proof",
        isApproved: true,
        isLocked: true,
        approvalId: record._id,
        approvedBy: inPerson ? null : actor.id,
        approvedAt: record.createdAt,
        lockedAt: record.createdAt,
      });
      await latest.save({ session });
    }

    const toStatus = approved ? S.PROOF_APPROVED : S.CHANGES_REQUESTED;
    order.status = toStatus;
    await order.save({ session });
    await OrderStatusHistory.create(
      [{
        businessId: order.businessId,
        orderId: order._id,
        fromStatus: S.PROOF_SENT,
        toStatus,
        actorType: "user",
        actorId: actor.id,
        actorRoles: normalizeRoles(actor.roles),
        reason: [inPerson ? "Customer decided in person." : "", reason].join(" ").trim(),
      }],
      { session }
    );
    await recordAudit({
      actor,
      businessId: order.businessId,
      action: approved ? AUDIT_ACTIONS.ORDER_PROOF_APPROVED : AUDIT_ACTIONS.ORDER_PROOF_CHANGES,
      targetType: "Order",
      targetId: order._id,
      changes: { proofVersion: latest.versionNumber, method: record.method },
      reason: reason || "Customer approved the proof",
      session,
    });

    const designers = await OrderAssignment.find({ orderId: order._id, role: "designer", endedAt: null })
      .select("staffId").session(session).lean();
    const secretaries = await User.find({ businessId: order.businessId, isActive: true, roles: "secretary" })
      .select("_id").session(session).lean();
    const recipients = new Set(
      [...designers.map((d) => d.staffId), ...(approved ? secretaries.map((u) => u._id) : [])].map(String)
    );
    recipients.delete(String(actor.id));
    for (const userId of recipients) {
      await createNotification({
        userId,
        businessId: order.businessId,
        type: approved ? NOTIFICATION_TYPES.ORDER_PROOF_APPROVED : NOTIFICATION_TYPES.ORDER_PROOF_CHANGES,
        title: approved ? "Proof approved" : "Changes requested",
        message: `Order ${order.orderNumber}: proof version ${latest.versionNumber}.`,
        link: `/orders/${order._id}`,
        session,
      });
    }
    return { decision, status: toStatus, version: latest.versionNumber };
  });
};
