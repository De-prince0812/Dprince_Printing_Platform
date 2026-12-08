import { ORDER_STATUSES as S } from "./order.constants.js";
import { idsMatch, looksLikeObjectId, normalizeRoles } from "./order-permissions.js";

// CENTRAL RULES: who may see which order. Pure, no database.
// canViewOrder answers for ONE order; buildOrderListFilter builds the
// database filter for a LIST. A test keeps the two in agreement.
//
// Rules (Blueprint roles, decisions D114/D115):
//  - Customer: their own orders, drafts included.
//  - Secretary / Admin: every SUBMITTED order of the business
//    (never a customer's draft).
//  - Designer / Operator / Rider: only orders they are assigned to
//    (assignments arrive in 11c; until then the list is empty).
//  - Anyone from another business: nothing.

const ASSIGNED_ROLES = ["designer", "operator", "rider"];

// A filter that matches nothing.
const nothing = () => ({ _id: { $in: [] } });

const isValidActor = (actor) =>
  looksLikeObjectId(actor?.id) &&
  looksLikeObjectId(actor?.businessId) &&
  normalizeRoles(actor.roles).length > 0;

// The registered customer who owns this order.
export const isOrderOwner = (order, actor) =>
  isValidActor(actor) &&
  normalizeRoles(actor.roles).includes("customer") &&
  order?.customerType === "registered" &&
  idsMatch(order.customerId, actor.id);

// Only the owning customer, in their own business, manages a draft.
// (This does NOT check the status; services check that separately.)
export const canManageDraft = (order, actor) =>
  Boolean(order) &&
  isValidActor(actor) &&
  idsMatch(order.businessId, actor.businessId) &&
  isOrderOwner(order, actor);

// assignedOrderIds: orders the person is assigned to (from 11c).
export const canViewOrder = (order, actor, { assignedOrderIds = [] } = {}) => {
  if (!order || !isValidActor(actor)) return false;
  if (!idsMatch(order.businessId, actor.businessId)) return false;

  if (isOrderOwner(order, actor)) return true;

  // Nobody but the owner ever sees a draft.
  if (order.status === S.DRAFT) return false;

  const roles = normalizeRoles(actor.roles);
  if (roles.includes("secretary") || roles.includes("admin")) return true;

  if (roles.some((role) => ASSIGNED_ROLES.includes(role))) {
    return assignedOrderIds.some((id) => idsMatch(id, order._id));
  }
  return false;
};

export const buildOrderListFilter = (actor, { assignedOrderIds = [] } = {}) => {
  if (!isValidActor(actor)) return nothing();

  const roles = normalizeRoles(actor.roles);
  const alternatives = [];

  if (roles.includes("customer")) {
    alternatives.push({ customerType: "registered", customerId: actor.id });
  }
  if (roles.includes("secretary") || roles.includes("admin")) {
    alternatives.push({ status: { $ne: S.DRAFT } });
  }
  if (roles.some((role) => ASSIGNED_ROLES.includes(role))) {
    const ids = assignedOrderIds.filter(looksLikeObjectId);
    if (ids.length > 0) {
      alternatives.push({ status: { $ne: S.DRAFT }, _id: { $in: ids } });
    }
  }

  if (alternatives.length === 0) return nothing();
  return { businessId: actor.businessId, $or: alternatives };
};