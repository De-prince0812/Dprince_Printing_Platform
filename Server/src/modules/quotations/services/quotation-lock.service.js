import Quotation from "../models/quotation.model.js";
import Order from "../../orders/models/order.model.js";
import { ORDER_STATUSES as S } from "../../orders/order.constants.js";
import { OrderRuleError } from "../../orders/order.errors.js";
import { isOrderOwner } from "../../orders/order-access.js";
import { normalizeRoles } from "../../orders/order-permissions.js";

// FOR THE PAYMENTS MODULE. Call this INSIDE the same transaction that saves the
// receipt, BEFORE changing the order status. From then on the quotation cannot change.
export const lockQuotationForReceipt = async ({ actor, orderId, version, session }) => {
  if (!session) throw new Error("lockQuotationForReceipt needs the receipt's transaction session.");
  const refuse = () => new OrderRuleError("Accept the current quotation before paying.", "QUOTATION_NOT_ACCEPTED", 409);

  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).session(session);
  // Walk-ins have no account: the Secretary records their transfer.
  const forWalkIn = order?.customerType === "walk_in" && normalizeRoles(actor.roles).includes("secretary");
  const paying = [S.AWAITING_PAYMENT, S.PAYMENT_SUBMITTED].includes(order?.status);
  if (!order || !paying || !(forWalkIn || isOrderOwner(order, actor))) throw refuse();
  const quotation = await Quotation.findOne({ orderId: order._id }).session(session);
  if (quotation?.status !== "accepted" || quotation.currentVersion !== version) throw refuse();

  // Kept from the first receipt; a resubmission does not move it.
  quotation.receiptSubmittedAt ??= new Date();
  await quotation.save({ session });
  return { quotationId: quotation._id, reference: quotation.reference, version };
};
