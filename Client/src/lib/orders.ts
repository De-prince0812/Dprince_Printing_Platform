// Shapes of what the order API returns, plus small display helpers.
// (These mirror server/src/modules/orders/order-presenter.js.)

export const ORDER_STATUSES = [
  "draft",
  "Requested",
  "In Design",
  "Proof Sent",
  "Changes Requested",
  "Proof Approved",
  "Quote Sent",
  "Quote Rejected",
  "Awaiting Payment",
  "Payment Submitted",
  "Payment Confirmed",
  "In Production",
  "Quality Check",
  "Rework Required",
  "Ready for Pickup",
  "Ready for Delivery",
  "Out for Delivery",
  "Completed",
  "Closed",
  "Cancelled",
  "Expired",
  "Refunded",
  "Admin Review Required",
  "Production Issue",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

// One row in the list.
export type OrderSummary = {
  id: string;
  orderNumber: string | null; // null while it is a draft
  status: OrderStatus;
  customerType: "registered" | "walk_in";
  customerName: string;
  itemCount: number;
  itemNames: string[]; // first three item names
  fulfillmentMethod: "pickup" | "delivery" | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// "draft" is stored in lower case; show it nicely.
export function statusLabel(status: string): string {
  return status === "draft" ? "Draft" : status;
}

// Dates are shown in Lagos time, whatever the visitor's computer says.
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

// ---- Full order (GET /api/orders/:id) ----

export type OrderItem = {
  id: string;
  name: string;
  serviceId: string | null;
  serviceName: string;
  description: string;
  quantity: number | null;
  specifications: { key: string; value: string }[];
  files: string[];
};

export type HistoryRow = {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  createdAt: string;
  // Customers get a role label only; staff also get a name.
  actor: { label: string; name?: string | null; roles?: string[] };
};

export type OrderDetail = {
  id: string;
  orderNumber: string | null;
  status: OrderStatus;
  customerType: "registered" | "walk_in";
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerInstructions: string;
  items: OrderItem[];
  fulfillmentMethod: "pickup" | "delivery" | null;
  deliveryAddress: {
    label: string;
    street: string;
    landmark: string;
    city: string;
    state: string;
  } | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  statusHistory: HistoryRow[];
};

// Date and time in Lagos time, for the history list.
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}