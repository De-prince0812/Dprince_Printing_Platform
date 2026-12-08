import { ORDER_CUSTOMER_ROLE } from "./order.constants.js";
import { OrderTransitionError } from "./order.errors.js";

// Pure helpers: no database, no side effects.

// An ObjectId is 24 hexadecimal characters. Works for ObjectId objects
// and strings, because String(objectId) gives the hex text.
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

export const looksLikeObjectId = (value) => {
  if (value === null || value === undefined) return false;
  return OBJECT_ID_PATTERN.test(String(value));
};

// Turn whatever we were given into a clean list of lowercase role names.
// Anything that is not a list of text gives an empty list (no roles).
export const normalizeRoles = (roles) => {
  if (!Array.isArray(roles)) return [];

  const cleaned = roles
    .filter((role) => typeof role === "string")
    .map((role) => role.trim().toLowerCase())
    .filter(Boolean);

  return [...new Set(cleaned)];
};

// Two ids match only if BOTH are real ids and they are equal.
// A missing id never matches anything (so a walk-in order,
// which has no customerId, matches no customer).
export const idsMatch = (a, b) => {
  if (!looksLikeObjectId(a) || !looksLikeObjectId(b)) return false;
  return String(a).toLowerCase() === String(b).toLowerCase();
};

// Check the person and the business before anything else.
// A record from another business is reported as "not found" (404).
export const assertActorAndBusiness = (
  order,
  actor,
  ErrorClass = OrderTransitionError
) => {
  if (!order) {
    throw new ErrorClass("Order not found.", "ORDER_NOT_FOUND", 404);
  }

  if (
    !actor ||
    !looksLikeObjectId(actor.id) ||
    !looksLikeObjectId(actor.businessId) ||
    normalizeRoles(actor.roles).length === 0
  ) {
    throw new ErrorClass(
      "A valid signed-in user is required.",
      "ORDER_ACTOR_INVALID",
      403
    );
  }

  if (!idsMatch(order.businessId, actor.businessId)) {
    throw new ErrorClass("Order not found.", "ORDER_BUSINESS_MISMATCH", 404);
  }
};

// Decide whether this person may make a change that the workflow table
// says is open to `allowedRoles`.
export const assertActorCanTransition = (
  order,
  actor,
  allowedRoles,
  ErrorClass = OrderTransitionError
) => {
  const actorRoles = normalizeRoles(actor?.roles);

  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    throw new ErrorClass(
      "This change is not allowed.",
      "ORDER_TRANSITION_FORBIDDEN",
      403
    );
  }

  const customerMayAct = allowedRoles.includes(ORDER_CUSTOMER_ROLE);
  // Customer-only means "customer" is the ONLY role listed.
  const customerOnly = customerMayAct && allowedRoles.length === 1;
  const staffRolesAllowed = allowedRoles.filter(
    (role) => role !== ORDER_CUSTOMER_ROLE
  );

  // 1. Staff path: any listed staff role is enough.
  //    (Skipped for customer-only rows; "admin" counts only if listed.)
  if (
    !customerOnly &&
    staffRolesAllowed.some((role) => actorRoles.includes(role))
  ) {
    return;
  }

  // 2. Customer path: customer must be listed AND own the order.
  if (customerMayAct && actorRoles.includes(ORDER_CUSTOMER_ROLE)) {
    if (idsMatch(order?.customerId, actor?.id)) return;

    throw new ErrorClass(
      "Only the customer who owns this order can do this.",
      "CUSTOMER_ORDER_OWNERSHIP_REQUIRED",
      403
    );
  }

  // 3. Refused. Customer-only rows get their own code, so staff
  //    (including the Admin) are told this belongs to the customer.
  if (customerOnly) {
    throw new ErrorClass(
      "This decision belongs to the customer.",
      "CUSTOMER_ACTION_REQUIRED",
      403
    );
  }

  throw new ErrorClass(
    "You are not allowed to make this change.",
    "ORDER_TRANSITION_FORBIDDEN",
    403
  );
};