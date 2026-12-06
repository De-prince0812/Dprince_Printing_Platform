
import mongoose from "mongoose";

import { ORDER_STATUSES as S } from "../order.constants.js";
import {
  getAllowedRoles,
  REASON_REQUIRED_STATUSES,
} from "../order-transitions.js";

// A consistent error class lets API controllers identify an order
// transition failure and return the correct HTTP response.
export class OrderTransitionError extends Error {
  constructor(
    message,
    statusCode = 400,
    code = "ORDER_TRANSITION_ERROR"
  ) {
    super(message);
    this.name = "OrderTransitionError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

// Normalise roles so the permission checks always work with an array.
// The current platform normally supplies actor.roles as an array.
const normalizeRoles = (roles) => {
  if (Array.isArray(roles)) {
    return roles.filter((role) => typeof role === "string");
  }

  if (typeof roles === "string") {
    return [roles];
  }

  return [];
};

// Convert MongoDB ObjectIds and strings to a comparable representation.
const idsMatch = (left, right) => {
  if (!left || !right) {
    return false;
  }

  return String(left) === String(right);
};

// Check that the actor is authenticated and belongs to the same business
// as the order. This prevents cross-business order updates.
const assertActorAndBusiness = (order, actor) => {
  const actorId = actor?.id ?? actor?._id;

  if (!actorId || !mongoose.isValidObjectId(actorId)) {
    throw new OrderTransitionError(
      "A valid authenticated actor is required.",
      401,
      "INVALID_ACTOR"
    );
  }

  if (
    !actor.businessId ||
    !mongoose.isValidObjectId(actor.businessId)
  ) {
    throw new OrderTransitionError(
      "The actor must belong to a valid business.",
      403,
      "ACTOR_BUSINESS_REQUIRED"
    );
  }

  if (!idsMatch(order.businessId, actor.businessId)) {
    throw new OrderTransitionError(
      "You cannot update an order belonging to another business.",
      403,
      "ORDER_BUSINESS_MISMATCH"
    );
  }
};

// Check whether the actor may perform the requested transition.
//
// Customer-only actions require:
// 1. The actor to have the customer role.
// 2. The actor to own this order.
//
// Admin's staff authority does not override customer-only decisions.
const assertActorCanTransition = (order, actor, allowedRoles) => {
  const actorId = actor.id ?? actor._id;
  const roles = normalizeRoles(actor.roles);

  if (allowedRoles.includes("customer")) {
    if (!roles.includes("customer")) {
      throw new OrderTransitionError(
        "This action is reserved for the customer.",
        403,
        "CUSTOMER_ACTION_REQUIRED"
      );
    }

    if (!idsMatch(order.customerId, actorId)) {
      throw new OrderTransitionError(
        "You can only make this decision on your own order.",
        403,
        "CUSTOMER_ORDER_OWNERSHIP_REQUIRED"
      );
    }

    return;
  }

  // Admin can perform staff-side transitions.
  const isAdmin = roles.includes("admin");

  // Otherwise, the actor must have at least one role permitted
  // for the particular transition.
  const hasRequiredStaffRole = allowedRoles.some(
    (role) => role !== "customer" && roles.includes(role)
  );

  if (!isAdmin && !hasRequiredStaffRole) {
    throw new OrderTransitionError(
      "You do not have permission to perform this order-status change.",
      403,
      "ORDER_TRANSITION_FORBIDDEN"
    );
  }
};

// Perform one permitted status transition.
//
// IMPORTANT:
// This generic service deliberately refuses every transition into
// In Production. It does not accept proofApproved or
// paymentFullyConfirmed booleans because values supplied by a caller
// are not proof that the database records satisfy the production rules.
//
// A dedicated production service will later verify the exact approved
// proof and confirmed full payment from persisted records.
export const transitionOrder = async ({
  order,
  toStatus,
  actor,
  reason = "",
  session,
} = {}) => {
  // Require a loaded Mongoose document, not an arbitrary object
  // assembled from request data.
  if (!order || typeof order.save !== "function") {
    throw new OrderTransitionError(
      "A loaded order document is required.",
      400,
      "ORDER_DOCUMENT_REQUIRED"
    );
  }

  if (!toStatus || typeof toStatus !== "string") {
    throw new OrderTransitionError(
      "A valid destination status is required.",
      400,
      "INVALID_DESTINATION_STATUS"
    );
  }

  // Reject a request that does not actually change the status.
  if (order.status === toStatus) {
    throw new OrderTransitionError(
      "The order is already in that status.",
      409,
      "ORDER_ALREADY_IN_STATUS"
    );
  }

  // Never allow this generic service to start production.
  // This applies to normal production and returns from rework/issues.
  if (toStatus === S.IN_PRODUCTION) {
    throw new OrderTransitionError(
      "Production cannot start until the server verifies an approved proof and confirmed full payment.",
      409,
      "PRODUCTION_GATE_REQUIRES_VERIFICATION"
    );
  }

  // Remember the status before making any changes.
  const fromStatus = order.status;

  // Find the permitted roles from the central transition table.
  const allowedRoles = getAllowedRoles(fromStatus, toStatus);

  if (!allowedRoles) {
    throw new OrderTransitionError(
      `Transition from "${fromStatus}" to "${toStatus}" is not allowed.`,
      409,
      "INVALID_ORDER_TRANSITION"
    );
  }

  // Verify the actor and the business boundary.
  assertActorAndBusiness(order, actor);

  // Verify that the actor is permitted to make this decision.
  assertActorCanTransition(order, actor, allowedRoles);

  // Normalise and validate the reason.
  const cleanReason =
    typeof reason === "string" ? reason.trim() : "";

  if (
    REASON_REQUIRED_STATUSES.includes(toStatus) &&
    !cleanReason
  ) {
    throw new OrderTransitionError(
      `A reason is required when moving an order to "${toStatus}".`,
      400,
      "TRANSITION_REASON_REQUIRED"
    );
  }

  // Apply the new status only after all permission checks pass.
  order.status = toStatus;

  // Append a history entry instead of replacing previous history.
  // This records who made the change and why.
  order.statusHistory.push({
    fromStatus,
    toStatus,
    actorId: actor.id ?? actor._id,
    actorType: "user",
    actorRoles: normalizeRoles(actor.roles),
    reason: cleanReason,
    changedAt: new Date(),
  });

  try {
    // Save the status and history together.
    // If a transaction session was supplied by the caller, use it.
    // optimisticConcurrency in the Order schema helps detect stale saves.
    await order.save(session ? { session } : {});

    return order;
  } catch (error) {
    // A VersionError means another request changed the document
    // after this request loaded it. Ask the caller to refresh.
    if (error?.name === "VersionError") {
      throw new OrderTransitionError(
        "This order was updated by someone else. Refresh it and try again.",
        409,
        "ORDER_CONCURRENT_UPDATE"
      );
    }

    throw error;
  }
};
