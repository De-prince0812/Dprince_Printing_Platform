import Order from "../models/order.model.js";
import { ORDER_STATUSES as S } from "../order.constants.js";
import { OrderRuleError } from "../order.errors.js";
import { looksLikeObjectId } from "../order-permissions.js";
import { canViewOrder } from "../order-access.js";
import { getAssignedOrderIds } from "./order-query.service.js";
import { transitionOrder } from "./order-transition.service.js";

// Cancel an order. Two checks, in this order:
//  1. Can this person SEE the order at all? If not: "not found".
//  2. Does the workflow table allow them to cancel it from its current
//     status? (Only Requested for now; later stages add rows.)
// The reason is mandatory; transitionOrder enforces that and writes
// the history row and the audit entry.
export const cancelOrder = async ({ actor, orderId, reason } = {}) => {
  const notFound = () => new OrderRuleError("Order not found.", "ORDER_NOT_FOUND", 404);
  if (!looksLikeObjectId(orderId) || !looksLikeObjectId(actor?.businessId)) throw notFound();

  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).lean();
  const assignedOrderIds = await getAssignedOrderIds(actor);
  if (!order || !canViewOrder(order, actor, { assignedOrderIds })) throw notFound();

  return transitionOrder({ orderId, toStatus: S.CANCELLED, actor, reason });
};