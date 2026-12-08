import { ORDER_STAFF_ROLES } from "./order.constants.js";
import { normalizeRoles } from "./order-permissions.js";

// Pure helpers: they decide WHAT a person is shown. Nothing is copied
// by accident: every field is listed here on purpose.

// Anyone holding a staff role gets the staff view.
export const isStaffViewer = (actor) =>
  normalizeRoles(actor?.roles).some((role) => ORDER_STAFF_ROLES.includes(role));

// Accepts a Mongoose document or a plain (lean) object.
const plain = (order) =>
  typeof order?.toObject === "function" ? order.toObject() : order;

const toPublicItem = (item) => ({
  id: item._id,
  name: item.name,
  serviceId: item.serviceId ?? null,
  serviceName: item.serviceNameSnapshot ?? "",
  description: item.description ?? "",
  quantity: item.quantity ?? null,
  specifications: (item.specifications ?? []).map((s) => ({ key: s.key, value: s.value })),
  files: (item.files ?? []).map(String),
});

const toPublicAddress = (a) =>
  a
    ? { label: a.label ?? "", street: a.street ?? "", landmark: a.landmark ?? "", city: a.city ?? "", state: a.state ?? "" }
    : null;

// The full order.
export const toPublicOrder = (order, { isStaff = false } = {}) => {
  const o = plain(order);
  const result = {
    id: o._id,
    orderNumber: o.orderNumber ?? null,
    status: o.status,
    customerType: o.customerType,
    customerName: o.customerName ?? "",
    customerPhone: o.customerPhone ?? "",
    customerEmail: o.customerEmail ?? "",
    customerInstructions: o.customerInstructions ?? "",
    items: (o.items ?? []).map(toPublicItem),
    fulfillmentMethod: o.fulfillmentMethod ?? null,
    deliveryAddress: toPublicAddress(o.deliveryAddress),
    submittedAt: o.submittedAt ?? null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
  if (isStaff) {
    result.customerId = o.customerId ?? null;
    result.createdBy = o.createdBy ?? null;
  }
  return result;
};

// A short version for lists.
export const toPublicSummary = (order) => {
  const o = plain(order);
  const items = o.items ?? [];
  return {
    id: o._id,
    orderNumber: o.orderNumber ?? null,
    status: o.status,
    customerType: o.customerType,
    customerName: o.customerName ?? "",
    itemCount: items.length,
    itemNames: items.slice(0, 3).map((i) => i.name),
    fulfillmentMethod: o.fulfillmentMethod ?? null,
    submittedAt: o.submittedAt ?? null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
};

const labelOf = (roles) =>
  normalizeRoles(roles)
    .map((role) => role.charAt(0).toUpperCase() + role.slice(1))
    .join(" & ") || "System";

// Customers get a role label only; staff also get the person's name.
export const toPublicHistoryRow = (row, { isStaff = false, names = new Map() } = {}) => {
  const actor = { label: row.actorType === "system" ? "System" : labelOf(row.actorRoles) };
  if (isStaff) {
    actor.name = row.actorId ? names.get(String(row.actorId)) ?? null : null;
    actor.roles = row.actorRoles ?? [];
  }
  return {
    id: row._id,
    fromStatus: row.fromStatus ?? null,
    toStatus: row.toStatus,
    reason: row.reason ?? "",
    createdAt: row.createdAt,
    actor,
  };
};