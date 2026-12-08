import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUS_VALUES } from "../order.constants.js";
import {
  getAllowedRoles,
  REASON_REQUIRED_STATUSES,
  isProductionGatedStatus,
} from "../order-transitions.js";
import { OrderTransitionError } from "../order.errors.js";
import {
  assertActorAndBusiness,
  assertActorCanTransition,
  looksLikeObjectId,
  normalizeRoles,
} from "../order-permissions.js";

// Applies ONE status change to an order that is already loaded INSIDE a
// transaction. It checks every rule, saves the new status and writes the
// history row, all with the caller's session, so both succeed or neither.
// Other services (such as order submission) reuse it.
export const applyOrderTransition = async ({
  order,
  toStatus,
  actor,
  reason = "",
  session,
} = {}) => {
  // A transaction is mandatory: status and history must save together.
  if (!session) {
    throw new OrderTransitionError(
      "A transaction is required for a status change.",
      "TRANSACTION_REQUIRED",
      500
    );
  }

  assertActorAndBusiness(order, actor);

  if (!ORDER_STATUS_VALUES.includes(toStatus)) {
    throw new OrderTransitionError(
      "That is not a valid order status.",
      "INVALID_DESTINATION_STATUS",
      400
    );
  }

  const fromStatus = order.status;

  if (fromStatus === toStatus) {
    throw new OrderTransitionError(
      "The order is already in that status.",
      "ORDER_ALREADY_IN_STATUS",
      409
    );
  }

  // MANDATORY RULE: nobody can start production here. No override and
  // no flags. A dedicated production service will check the stored
  // proof and payment records.
  if (isProductionGatedStatus(toStatus)) {
    throw new OrderTransitionError(
      "Production can only start after the server verifies the approved proof and confirmed full payment.",
      "PRODUCTION_GATE_REQUIRES_VERIFICATION",
      409
    );
  }

  const allowedRoles = getAllowedRoles(fromStatus, toStatus);
  if (!allowedRoles) {
    throw new OrderTransitionError(
      `Moving an order from "${fromStatus}" to "${toStatus}" is not allowed.`,
      "INVALID_ORDER_TRANSITION",
      409
    );
  }

  assertActorCanTransition(order, actor, allowedRoles);

  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (REASON_REQUIRED_STATUSES.includes(toStatus) && !cleanReason) {
    throw new OrderTransitionError(
      `A reason is required when moving an order to "${toStatus}".`,
      "TRANSITION_REASON_REQUIRED",
      400
    );
  }
  if (cleanReason.length > 500) {
    throw new OrderTransitionError(
      "The reason cannot be longer than 500 characters.",
      "TRANSITION_REASON_TOO_LONG",
      400
    );
  }

  order.status = toStatus;
  try {
    await order.save({ session });
  } catch (error) {
    // Someone else changed the order after we loaded it.
    if (error?.name === "VersionError") {
      throw new OrderTransitionError(
        "This order was changed by someone else. Reload it and try again.",
        "ORDER_CONCURRENT_UPDATE",
        409
      );
    }
    throw error;
  }

  // Append-only history row, in the same transaction.
  await OrderStatusHistory.create(
    [
      {
        businessId: order.businessId,
        orderId: order._id,
        fromStatus,
        toStatus,
        actorType: "user",
        actorId: actor.id,
        actorRoles: normalizeRoles(actor.roles),
        reason: cleanReason,
      },
    ],
    { session }
  );

  return order;
};

// The service the controllers call. It takes an order ID (not a
// pre-loaded document) and re-reads the order INSIDE the transaction,
// so a retry never reuses a half-changed copy.
export const transitionOrder = async ({
  orderId,
  toStatus,
  actor,
  reason = "",
} = {}) => {
  if (!looksLikeObjectId(orderId) || !looksLikeObjectId(actor?.businessId)) {
    throw new OrderTransitionError("Order not found.", "ORDER_NOT_FOUND", 404);
  }

  return runInTransaction(async (session) => {
    // Scoped to the actor's business: another business's order is "not found".
    const order = await Order.findOne({
      _id: orderId,
      businessId: actor.businessId,
    }).session(session);

    const fromStatus = order?.status;
    await applyOrderTransition({ order, toStatus, actor, reason, session });

    await recordAudit({
      actor,
      businessId: order.businessId,
      action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
      targetType: "Order",
      targetId: order._id,
      changes: { from: fromStatus, to: toStatus },
      reason:
        (typeof reason === "string" && reason.trim()) ||
        `Status changed to ${toStatus}`,
      session,
    });

    return order;
  });
};