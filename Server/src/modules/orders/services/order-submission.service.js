import Order from "../models/order.model.js";
import File from "../../files/models/file.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../order.constants.js";
import { OrderSubmissionError } from "../order.errors.js";
import {
  assertActorAndBusiness,
  idsMatch,
  looksLikeObjectId,
  normalizeRoles,
} from "../order-permissions.js";
import { getSubmissionProblems } from "../order-validation.js";
import { generateOrderNumber } from "./order-number.service.js";
import { applyOrderTransition } from "./order-transition.service.js";
import { notifyOrderReceived } from "./order-notifications.service.js";

const notFound = () =>
  new OrderSubmissionError("Order not found.", "ORDER_NOT_FOUND", 404);

// Decision D114: drafts belong to registered customers only, so only
// the owning customer can submit one. Staff, other customers and
// other businesses all get "not found" (they must not learn it exists).
export const assertSubmissionPermission = (order, actor) => {
  const isOwner =
    normalizeRoles(actor?.roles).includes("customer") &&
    order.customerType === "registered" &&
    idsMatch(order.customerId, actor.id);

  if (!isOwner) throw notFound();
};

// Every file on the order must: exist, belong to this business and to
// the order's customer, be a customer upload, not be attached to any
// order yet, and not be approved-for-deletion or deleted.
export const findFileProblems = async (order, session) => {
  const ids = [
    ...new Set(order.items.flatMap((item) => (item.files ?? []).map(String))),
  ];
  if (ids.length === 0) return [];

  let query = File.find({
    _id: { $in: ids },
    businessId: order.businessId,
    ownerId: order.customerId,
    category: "customer_upload",
    orderId: null,
    deletionStatus: { $in: ["not_eligible", "eligible"] },
  })
    .select("_id")
    .lean();
  if (session) query = query.session(session);

  const usable = new Set((await query).map((file) => String(file._id)));
  return ids
    .filter((id) => !usable.has(id))
    .map((id) => ({
      field: "files",
      message: `File ${id} cannot be attached to this order.`,
    }));
};

// Throws if the draft is not ready. Returns the file ids to link.
const assertReadyToSubmit = async (order, session) => {
  const problems = [
    ...getSubmissionProblems(order),
    ...(await findFileProblems(order, session)),
  ];
  if (problems.length > 0) {
    throw new OrderSubmissionError(
      "Complete the order details before submitting.",
      "ORDER_VALIDATION_FAILED",
      400,
      problems
    );
  }
  return [
    ...new Set(order.items.flatMap((item) => (item.files ?? []).map(String))),
  ];
};

// Submit a customer's own draft.
// 1. Cheap checks and validation BEFORE a number is used.
// 2. Allocate the number (outside the transaction; may leave a gap).
// 3. One transaction: re-read, re-validate, link files, number, status,
//    history, audit, notifications. All or nothing.
export const submitDraftOrder = async ({ orderId, actor, now = new Date() } = {}) => {
  if (!looksLikeObjectId(orderId)) throw notFound();
  if (!looksLikeObjectId(actor?.id) || !looksLikeObjectId(actor?.businessId)) {
    throw new OrderSubmissionError(
      "A valid signed-in user is required.",
      "ORDER_ACTOR_INVALID",
      403
    );
  }

  const draft = await Order.findOne({ _id: orderId, businessId: actor.businessId });
  assertActorAndBusiness(draft, actor, OrderSubmissionError);
  assertSubmissionPermission(draft, actor);

  if (draft.status !== S.DRAFT) {
    throw new OrderSubmissionError(
      "Only a draft order can be submitted.",
      "ORDER_NOT_A_DRAFT",
      409
    );
  }

  // Invalid drafts never consume an order number.
  await assertReadyToSubmit(draft, null);

  const submittedAt = new Date(now);
  const allocated = await generateOrderNumber({
    businessId: draft.businessId,
    date: submittedAt,
  });

  return runInTransaction(async (session) => {
    try {
      // Re-read inside the transaction: the draft may have changed or
      // been submitted by a simultaneous request.
      const order = await Order.findOne({
        _id: draft._id,
        businessId: draft.businessId,
      }).session(session);

      if (!order || order.status !== S.DRAFT) {
        throw new OrderSubmissionError(
          "This draft was already submitted or changed. Reload your orders.",
          "DRAFT_SUBMISSION_CONFLICT",
          409
        );
      }
      assertSubmissionPermission(order, actor);

      const fileIds = await assertReadyToSubmit(order, session);

      if (fileIds.length > 0) {
        const linked = await File.updateMany(
          { _id: { $in: fileIds }, orderId: null },
          { $set: { orderId: order._id } },
          { session }
        );
        if (linked.modifiedCount !== fileIds.length) {
          throw new OrderSubmissionError(
            "A file on this order changed while submitting. Try again.",
            "DRAFT_SUBMISSION_CONFLICT",
            409
          );
        }
      }

      order.orderNumber = allocated.orderNumber;
      order.orderYear = allocated.orderYear;
      order.orderSequence = allocated.orderSequence;
      order.submittedAt = submittedAt;

      await applyOrderTransition({ order, toStatus: S.REQUESTED, actor, session });

      await recordAudit({
        actor,
        businessId: order.businessId,
        action: AUDIT_ACTIONS.ORDER_SUBMITTED,
        targetType: "Order",
        targetId: order._id,
        changes: {
          orderNumber: order.orderNumber,
          itemCount: order.items.length,
          fulfillmentMethod: order.fulfillmentMethod,
        },
        reason: "Customer submitted an order draft",
        session,
      });

      await notifyOrderReceived({ order, actor, session });
      return order;
    } catch (error) {
      if (error?.code === "ORDER_CONCURRENT_UPDATE") {
        throw new OrderSubmissionError(
          "This draft was already submitted or changed. Reload your orders.",
          "DRAFT_SUBMISSION_CONFLICT",
          409
        );
      }
      throw error;
    }
  });
};