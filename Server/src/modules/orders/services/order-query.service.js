import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import User from "../../users/models/user.model.js";
import { ORDER_STATUS_VALUES } from "../order.constants.js";
import { OrderRuleError } from "../order.errors.js";
import { looksLikeObjectId } from "../order-permissions.js";
import { buildOrderListFilter, canViewOrder } from "../order-access.js";
import {
  isStaffViewer,
  toPublicOrder,
  toPublicSummary,
  toPublicHistoryRow,
} from "../order-presenter.js";

import { getAssignedOrderIds } from "../../orderAssignments/services/order-assignment.service.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const notFound = () => new OrderRuleError("Order not found.", "ORDER_NOT_FOUND", 404);

// The orders a designer, operator or rider is assigned to.
// Assignments arrive in checkpoint 11c; until then nobody has any.
// This is the ONE place that will change.
export { getAssignedOrderIds };

export const listOrders = async ({ actor, query = {} } = {}) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);

  const assignedOrderIds = await getAssignedOrderIds(actor);
  let filter = buildOrderListFilter(actor, { assignedOrderIds });

  if (query.status !== undefined && query.status !== "") {
    if (typeof query.status !== "string" || !ORDER_STATUS_VALUES.includes(query.status)) {
      throw new OrderRuleError("That is not a valid order status.", "INVALID_STATUS_FILTER", 400);
    }
    filter = { $and: [filter, { status: query.status }] };
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);

  return {
    orders: orders.map(toPublicSummary),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

// One order plus its status history. A missing order, another
// business's order, and an order you may not see all look the same.
export const getOrderDetail = async ({ actor, orderId } = {}) => {
  if (!looksLikeObjectId(orderId) || !looksLikeObjectId(actor?.businessId)) throw notFound();

  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).lean();
  const assignedOrderIds = await getAssignedOrderIds(actor);
  if (!order || !canViewOrder(order, actor, { assignedOrderIds })) throw notFound();

  const isStaff = isStaffViewer(actor);
  const rows = await OrderStatusHistory.find({ orderId: order._id, businessId: order.businessId })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  // Staff see names; customers never do.
  let names = new Map();
  if (isStaff) {
    const ids = [...new Set(rows.map((r) => r.actorId).filter(Boolean).map(String))];
    if (ids.length > 0) {
      const users = await User.find({ _id: { $in: ids }, businessId: order.businessId })
        .select("name")
        .lean();
      names = new Map(users.map((u) => [String(u._id), u.name]));
    }
  }

  return {
    ...toPublicOrder(order, { isStaff }),
    statusHistory: rows.map((row) => toPublicHistoryRow(row, { isStaff, names })),
  };
};