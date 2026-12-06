
import mongoose from "mongoose";

import { ORDER_STATUSES as S } from "../order.constants.js";
import { generateOrderNumber } from "./order-number.service.js";
import { transitionOrder } from "./order-transition.service.js";

// Submission-specific errors have stable codes so the API controller
// can return useful responses to the customer or staff member.
export class OrderSubmissionError extends Error {
  constructor(
    message,
    statusCode = 400,
    code = "ORDER_SUBMISSION_ERROR"
  ) {
    super(message);
    this.name = "OrderSubmissionError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

// Normalise the roles from the authenticated user.
const getActorRoles = (actor) => {
  if (Array.isArray(actor?.roles)) {
    return actor.roles.filter((role) => typeof role === "string");
  }

  if (typeof actor?.roles === "string") {
    return [actor.roles];
  }

  return [];
};

// Compare ObjectIds and strings consistently.
const idsMatch = (left, right) => {
  return Boolean(left && right && String(left) === String(right));
};

// Check whether this actor is allowed to submit this particular draft.
export const assertSubmissionPermission = (order, actor) => {
  const actorId = actor?.id ?? actor?._id;

  if (!actorId || !mongoose.isValidObjectId(actorId)) {
    throw new OrderSubmissionError(
      "A valid authenticated user is required.",
      401,
      "INVALID_ACTOR"
    );
  }

  if (
    !actor.businessId ||
    !mongoose.isValidObjectId(actor.businessId)
  ) {
    throw new OrderSubmissionError(
      "The authenticated user must belong to a business.",
      403,
      "ACTOR_BUSINESS_REQUIRED"
    );
  }

  // An order must never be submitted through another business.
  if (!idsMatch(order.businessId, actor.businessId)) {
    throw new OrderSubmissionError(
      "You cannot submit an order belonging to another business.",
      403,
      "ORDER_BUSINESS_MISMATCH"
    );
  }

  const roles = getActorRoles(actor);

  // Secretary and Admin may submit orders on behalf of customers.
  // This includes walk-in orders, which have no customer account.
  if (roles.includes("admin") || roles.includes("secretary")) {
    return;
  }

  // A normal customer may submit only their own registered order.
  if (roles.includes("customer")) {
    if (order.customerType !== "registered" || !order.customerId) {
      throw new OrderSubmissionError(
        "A customer account can only submit an order linked to that account.",
        403,
        "CUSTOMER_ACCOUNT_ORDER_REQUIRED"
      );
    }

    if (!idsMatch(order.customerId, actorId)) {
      throw new OrderSubmissionError(
        "You can only submit your own order.",
        403,
        "CUSTOMER_ORDER_OWNERSHIP_REQUIRED"
      );
    }

    return;
  }

  throw new OrderSubmissionError(
    "Only the customer, Secretary or Admin can submit this order.",
    403,
    "ORDER_SUBMISSION_FORBIDDEN"
  );
};

// Validate the draft using the Order model's submitted-order rules
// without allocating a real order number.
//
// A temporary placeholder is used only in memory. It is restored
// immediately after validation and is never saved to MongoDB.
export const validateDraftForSubmission = async (order) => {
  const originalValues = {
    status: order.status,
    orderNumber: order.orderNumber,
    orderYear: order.orderYear,
    orderSequence: order.orderSequence,
    submittedAt: order.submittedAt,
  };

  try {
    // Temporarily make the document look like a submitted order
    // so the model's pre-validate hook checks all required fields.
    order.status = S.REQUESTED;
    order.orderNumber = "DPR-2000-000001";
    order.orderYear = 2000;
    order.orderSequence = 1;
    order.submittedAt = new Date();

    // Run schema validation without saving the document.
    await order.validate();
  } finally {
    // Restore the original draft values even if validation fails.
    order.status = originalValues.status;
    order.orderNumber = originalValues.orderNumber;
    order.orderYear = originalValues.orderYear;
    order.orderSequence = originalValues.orderSequence;
    order.submittedAt = originalValues.submittedAt;
  }
};

// Submit a previously saved draft.
//
// The order must be a loaded Mongoose document. The caller should load
// it using an order ID and business/customer access checks before calling
// this service.
export const submitDraftOrder = async ({
  order,
  actor,
  date = new Date(),
  session,
} = {}) => {
  if (!order || typeof order.save !== "function" || !order._id) {
    throw new OrderSubmissionError(
      "A saved order document is required.",
      400,
      "SAVED_ORDER_REQUIRED"
    );
  }

  // A new, unsaved document cannot be submitted through this service.
  if (order.isNew) {
    throw new OrderSubmissionError(
      "Save the draft before submitting it.",
      409,
      "ORDER_MUST_BE_SAVED"
    );
  }

  // Only drafts may be submitted.
  if (order.status !== S.DRAFT) {
    throw new OrderSubmissionError(
      "Only a draft order can be submitted.",
      409,
      "ORDER_NOT_A_DRAFT"
    );
  }

  // Do not allow an order number to be assigned a second time.
  if (
    order.orderNumber ||
    order.orderYear !== null ||
    order.orderSequence !== null ||
    order.submittedAt
  ) {
    throw new OrderSubmissionError(
      "This draft already contains submission information.",
      409,
      "DRAFT_ALREADY_HAS_SUBMISSION_DATA"
    );
  }

  // Check permission before consuming an order number.
  assertSubmissionPermission(order, actor);

  // Validate the customer's or Secretary's draft before allocating
  // a permanent number. Invalid drafts do not consume numbers.
  try {
    await validateDraftForSubmission(order);
  } catch (error) {
    if (error?.name === "ValidationError") {
      throw new OrderSubmissionError(
        "Complete the required order details before submitting.",
        400,
        "ORDER_VALIDATION_FAILED"
      );
    }

    throw error;
  }

  // Allocate the number outside the order transaction.
  // If saving the order subsequently fails, the number remains consumed.
  const allocatedNumber = await generateOrderNumber({
    businessId: order.businessId,
    date,
  });

  // Assign the number fields together.
  order.orderNumber = allocatedNumber.orderNumber;
  order.orderYear = allocatedNumber.orderYear;
  order.orderSequence = allocatedNumber.orderSequence;
  order.submittedAt = new Date();

  // Use the central transition service to move the order from draft
  // to Requested and append the first status-history entry.
  //
  // The Order schema's optimisticConcurrency setting detects a stale
  // document if another request submitted the same draft first.
  try {
    const submittedOrder = await transitionOrder({
      order,
      toStatus: S.REQUESTED,
      actor,
      reason: "",
      session,
    });

    return submittedOrder;
  } catch (error) {
    // Do not attempt to reuse the allocated number.
    // If this was a concurrent submission, the other request may
    // already have successfully submitted the order.
    if (
      error?.code === "ORDER_CONCURRENT_UPDATE" ||
      error?.name === "VersionError"
    ) {
      throw new OrderSubmissionError(
        "This draft was updated by another request. Refresh your orders and check whether it has already been submitted.",
        409,
        "DRAFT_SUBMISSION_CONFLICT"
      );
    }

    throw error;
  }
};
