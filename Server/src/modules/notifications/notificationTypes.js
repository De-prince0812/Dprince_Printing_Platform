// The ONLY allowed notification types. Add new ones here first,
// as each feature (proofs, quotations, payments...) is built.

// NOTE: The notification types are used in the notifications table to identify the type of notification.
export const NOTIFICATION_TYPES = {
  PASSWORD_CHANGED: "security.password_changed",
  PHONE_CHANGED: "security.phone_changed",
  ORDER_SUBMITTED: "order.submitted",
  ORDER_STATUS_CHANGED: "order.status_changed",

  // Sent to the customer when their request has been received.
  ORDER_RECEIVED: "order.received",
  // Sent to the Secretaries (or the Admins if no Secretary exists)
  // when a new order arrives.
  ORDER_NEW: "order.new",
  ORDER_ASSIGNED: "order.assigned",
  ORDER_PROOF_READY: "order.proof_ready",
  ORDER_PROOF_APPROVED: "order.proof_approved",
  ORDER_PROOF_CHANGES: "order.proof_changes",
  ORDER_PAYMENT_SUBMITTED: "order.payment_submitted",
  ORDER_QUOTE_SENT: "order.quote_sent",
  ORDER_QUOTE_WITHDRAWN: "order.quote_withdrawn",
  ORDER_QUOTE_DECIDED: "order.quote_decided",
};