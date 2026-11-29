// The ONLY allowed notification types. Add new ones here first,
// as each feature (proofs, quotations, payments...) is built.

// NOTE: The notification types are used in the notifications table to identify the type of notification.
export const NOTIFICATION_TYPES = {
  PASSWORD_CHANGED: "security.password_changed",
  PHONE_CHANGED: "security.phone_changed",
};