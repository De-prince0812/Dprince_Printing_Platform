import { ORDER_STATUSES as S } from "./order.constants.js";

// This table is the central workflow permission map.
//
// Each key is the current status.
// Each nested key is a permitted next status.
// Each array contains the roles allowed to perform that transition.
//
// SAFE BY DEFAULT: a status with no row here has no way out.
// Later stages (payments, delivery, refunds...) add their own rows.
//
// Admin is included on staff-side transitions.
// Customer decisions remain customer-only.
export const ORDER_TRANSITIONS = Object.freeze({
  // Submitting a draft starts the actual order workflow.
  [S.DRAFT]: {
    [S.REQUESTED]: ["customer", "secretary", "admin"],
  },

  [S.REQUESTED]: {
    [S.IN_DESIGN]: ["designer", "admin"],
    // Cancelling before design work starts. Reason required.
    [S.CANCELLED]: ["customer", "secretary", "admin"],
  },

  [S.IN_DESIGN]: {
    [S.PROOF_SENT]: ["designer", "admin"],
  },

  // Only the customer can approve a proof or request changes.
  [S.PROOF_SENT]: {
    [S.CHANGES_REQUESTED]: ["customer"],
    [S.PROOF_APPROVED]: ["customer"],
  },

  [S.CHANGES_REQUESTED]: {
    [S.IN_DESIGN]: ["designer", "admin"],
  },

  [S.PROOF_APPROVED]: {
    [S.QUOTE_SENT]: ["secretary", "admin"],
  },

  // The customer decides whether to reject the quote
  // or proceed to the payment stage.
  [S.QUOTE_SENT]: {
    [S.QUOTE_REJECTED]: ["customer"],
    [S.AWAITING_PAYMENT]: ["customer"],
  },

  [S.QUOTE_REJECTED]: {
    [S.QUOTE_SENT]: ["secretary", "admin"],
  },

  [S.AWAITING_PAYMENT]: {
    [S.PAYMENT_SUBMITTED]: ["customer"],
  },

  [S.PAYMENT_SUBMITTED]: {
    [S.PAYMENT_CONFIRMED]: ["secretary", "admin"],
    [S.AWAITING_PAYMENT]: ["secretary", "admin"],
    [S.ADMIN_REVIEW_REQUIRED]: ["admin"],
  },

  // This row appears in the map, but the generic transition service
  // REFUSES entry into In Production (see PRODUCTION_GATED_STATUSES).
  // A dedicated service must verify the stored proof and payment records.
  [S.PAYMENT_CONFIRMED]: {
    [S.IN_PRODUCTION]: ["operator", "admin"],
  },

  [S.IN_PRODUCTION]: {
    [S.QUALITY_CHECK]: ["operator", "admin"],
    [S.PRODUCTION_ISSUE]: ["operator", "admin"],
  },

  [S.QUALITY_CHECK]: {
    [S.READY_FOR_PICKUP]: ["secretary", "admin"],
    [S.READY_FOR_DELIVERY]: ["secretary", "admin"],
    [S.REWORK_REQUIRED]: ["operator", "admin"],
  },

  [S.REWORK_REQUIRED]: {
    [S.IN_PRODUCTION]: ["operator", "admin"],
  },

  [S.READY_FOR_PICKUP]: {
    [S.COMPLETED]: ["secretary", "admin"],
  },

  [S.READY_FOR_DELIVERY]: {
    [S.OUT_FOR_DELIVERY]: ["rider", "admin"],
  },

  [S.OUT_FOR_DELIVERY]: {
    [S.COMPLETED]: ["rider", "admin"],
  },

  [S.PRODUCTION_ISSUE]: {
    [S.IN_PRODUCTION]: ["operator", "admin"],
    [S.QUALITY_CHECK]: ["operator", "admin"],
    [S.ADMIN_REVIEW_REQUIRED]: ["admin"],
  },
});

// These transitions require an explanation in the history.
// For example, a customer requesting changes must explain what is wrong.
export const REASON_REQUIRED_STATUSES = Object.freeze([
  S.CHANGES_REQUESTED,
  S.QUOTE_REJECTED,
  S.ADMIN_REVIEW_REQUIRED,
  S.PRODUCTION_ISSUE,
  S.REWORK_REQUIRED,
  S.CANCELLED,
]);

// MANDATORY RULE: production can never start without the exact approved
// proof AND confirmed full payment. The generic transition service refuses
// every move INTO these statuses. Only the dedicated production service
// (built later) may do it, after checking the stored records.
export const PRODUCTION_GATED_STATUSES = Object.freeze([S.IN_PRODUCTION]);

// Return the permitted roles for a particular transition.
// Return null if the transition is not in the policy table.
export const getAllowedRoles = (fromStatus, toStatus) => {
  return ORDER_TRANSITIONS[fromStatus]?.[toStatus] ?? null;
};

// This helper identifies customer-only actions.
// It prevents Admin from using their staff authority to make
// a decision that belongs to the customer.
export const isCustomerOnlyTransition = (fromStatus, toStatus) => {
  const roles = getAllowedRoles(fromStatus, toStatus);

  return (
    Array.isArray(roles) &&
    roles.length === 1 &&
    roles[0] === "customer"
  );
};

// True when the generic service must refuse to enter this status.
export const isProductionGatedStatus = (toStatus) =>
  PRODUCTION_GATED_STATUSES.includes(toStatus);