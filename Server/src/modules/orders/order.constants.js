// Centralise all order-related values in one place.
// This prevents spelling differences between models, services and routes.

export const ORDER_STATUSES = Object.freeze({
  // A draft has not yet been submitted and has no order number.
  DRAFT: "draft",

  // Normal order workflow statuses.
  REQUESTED: "Requested",
  IN_DESIGN: "In Design",
  PROOF_SENT: "Proof Sent",
  CHANGES_REQUESTED: "Changes Requested",
  PROOF_APPROVED: "Proof Approved",
  QUOTE_SENT: "Quote Sent",
  QUOTE_REJECTED: "Quote Rejected",
  AWAITING_PAYMENT: "Awaiting Payment",
  PAYMENT_SUBMITTED: "Payment Submitted",
  PAYMENT_CONFIRMED: "Payment Confirmed",
  IN_PRODUCTION: "In Production",
  QUALITY_CHECK: "Quality Check",
  REWORK_REQUIRED: "Rework Required",
  READY_FOR_PICKUP: "Ready for Pickup",
  READY_FOR_DELIVERY: "Ready for Delivery",
  OUT_FOR_DELIVERY: "Out for Delivery",
  COMPLETED: "Completed",

  // Exceptional and administrative statuses.
  // These will receive dedicated business rules where necessary.
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  REFUNDED: "Refunded",
  ADMIN_REVIEW_REQUIRED: "Admin Review Required",
  PRODUCTION_ISSUE: "Production Issue",
});

// Mongoose uses this array to validate status values.
// It is generated from ORDER_STATUSES so the values cannot drift apart.
export const ORDER_STATUS_VALUES = Object.freeze(
  Object.values(ORDER_STATUSES)
);

// An order has one fulfilment method.
// Shop-order fulfilment rules will be handled separately.
export const ORDER_FULFILLMENT_METHODS = Object.freeze([
  "pickup",
  "delivery",
]);

// Registered customers have an account.
// Walk-in customers do not need an account; their contact details
// are stored directly on the order.
export const ORDER_CUSTOMER_TYPES = Object.freeze([
  "registered",
  "walk_in",
]);

// These are the platform roles that may participate in order work.
export const ORDER_STAFF_ROLES = Object.freeze([
  "admin",
  "designer",
  "operator",
  "secretary",
  "rider",
]);

// Keep the customer role name consistent across order services.
export const ORDER_CUSTOMER_ROLE = "customer";

// Size limits for one order. The model and the validation both read
// these numbers, so a limit is changed in exactly one place.
export const ORDER_LIMITS = Object.freeze({
  MAX_ITEMS: 20,            // items (lines) in one order
  MAX_FILES_PER_ITEM: 10,   // uploaded files attached to one item
  MAX_SPECIFICATIONS: 20,   // key/value specification pairs per item
  MAX_QUANTITY: 100000,     // largest quantity on one item
  SPEC_KEY_MAX: 60,         // characters in a specification name
  SPEC_VALUE_MAX: 300,      // characters in a specification value
  INSTRUCTIONS_MAX: 1000,   // characters in customer instructions
  
});


export const MAX_DRAFTS_PER_CUSTOMER = 6;  // number of draft orders a customer can have at once. 