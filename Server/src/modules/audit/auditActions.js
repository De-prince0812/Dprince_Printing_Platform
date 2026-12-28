// The ONLY allowed audit actions. Adding a new kind of entry means
// adding it here first, so a typo can never create a stray action code.
// We add more as each feature is built.

export const AUDIT_ACTIONS = {
  ADMIN_CREATED: "admin.created",
  STAFF_CREATED: "staff.created",
  CUSTOMER_ACCOUNT_CREATED: "customer.account_created",
  STAFF_ROLES_CHANGED: "staff.roles_changed",
  CUSTOMER_SUSPENDED: "customer.suspended",
  CUSTOMER_REACTIVATED: "customer.reactivated",
  CUSTOMER_PROFILE_UPDATED: "customer.profile_updated",
  CUSTOMER_PASSWORD_CHANGED: "customer.password_changed",
  CUSTOMER_ADDRESS_ADDED: "customer.address_added",
  CUSTOMER_ADDRESS_UPDATED: "customer.address_updated",
  CUSTOMER_ADDRESS_DEFAULT_CHANGED: "customer.address_default_changed",
  CUSTOMER_ADDRESS_DELETED: "customer.address_deleted",
  STAFF_PASSWORD_CHANGED: "staff.password_changed",
  STAFF_DEACTIVATED: "staff.deactivated",
  STAFF_REACTIVATED: "staff.reactivated",
  FILE_DELETION_APPROVED: "file.deletion_approved",
  FILE_DELETED: "file.deleted",
  FILE_DELETION_FAILED: "file.deletion_failed",
  SERVICE_CREATED: "service.created",
  SERVICE_UPDATED: "service.updated",
  SERVICE_DEACTIVATED: "service.deactivated",
  SERVICE_REACTIVATED: "service.reactivated",
  ORDER_SUBMITTED: "order.submitted",
  ORDER_STATUS_CHANGED: "order.status_changed",
  ORDER_DRAFT_CREATED: "order.draft_created",
  ORDER_DRAFT_UPDATED: "order.draft_updated",
  ORDER_DRAFT_DELETED: "order.draft_deleted",
  ORDER_WALK_IN_RECORDED: "order.walk_in_recorded",
  ORDER_REORDERED: "order.reordered",
  ORDER_ASSIGNED: "order.assigned",
  ORDER_PROOF_SENT: "order.proof_sent",
  ORDER_PROOF_APPROVED: "order.proof_approved",
  ORDER_PROOF_CHANGES: "order.proof_changes",
};

export const AUDIT_TARGET_TYPES = ["User", "Business", "File", "Service", "OrderDraft", "Order"];