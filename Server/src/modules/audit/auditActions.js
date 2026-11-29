// The ONLY allowed audit actions. Adding a new kind of entry means
// adding it here first, so a typo can never create a stray action code.
// We add more as each feature is built.

export const AUDIT_ACTIONS = {
  ADMIN_CREATED: "admin.created",
  STAFF_CREATED: "staff.created",
  STAFF_ROLES_CHANGED: "staff.roles_changed",
  CUSTOMER_SUSPENDED: "customer.suspended",
  CUSTOMER_REACTIVATED: "customer.reactivated",
};

export const AUDIT_TARGET_TYPES = ["User", "Business"];