import Quotation from "../models/quotation.model.js";
import QuotationVersion from "../models/quotation-version.model.js";
import QuotationDecision from "../models/quotation-decision.model.js";
import ProofApproval from "../../proofs/models/proof-approval.model.js";
import File from "../../files/models/file.model.js";
import Order from "../../orders/models/order.model.js";
import OrderStatusHistory from "../../orders/models/order-status-history.model.js";
import User from "../../users/models/user.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { createNotification } from "../../notifications/notification.service.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../../orders/order.constants.js";
import { OrderRuleError } from "../../orders/order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../../orders/order-permissions.js";
import { isOrderOwner } from "../../orders/order-access.js";
import { priceQuotation } from "./quotation-pricing.service.js";

const fail = (message, code, status = 409) => new OrderRuleError(message, code, status);
const notFound = () => fail("Order not found.", "ORDER_NOT_FOUND", 404);
const hasRole = (actor, ...roles) => normalizeRoles(actor?.roles).some((role) => roles.includes(role));
const isStaff = (actor) => hasRole(actor, "secretary", "admin");

const loadOrder = async (orderId, actor, session = null) => {
  if (!looksLikeObjectId(orderId)) throw notFound();
  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).session(session);
  if (!order || order.status === S.DRAFT) throw notFound();
  return order;
};

const loadStaffOrder = async (orderId, actor, session) => {
  if (!isStaff(actor)) throw notFound();
  return loadOrder(orderId, actor, session);
};

const checkReason = (value, required) => {
  const reason = typeof value === "string" ? value.trim() : "";
  if ((required && reason.length < 3) || reason.length > 500) {
    throw fail("Give a reason (3 to 500 characters).", "REASON_REQUIRED", 400);
  }
  return reason;
};

const refuseIfLocked = (quotation) => {
  if (quotation?.receiptSubmittedAt) {
    throw fail("A payment receipt has been submitted, so this quotation can no longer change.", "QUOTATION_LOCKED");
  }
};

// The approved, locked file must still be the newest proof on the order.
const approvedProof = async (order, session) => {
  const newest = await File.findOne({ orderId: order._id, category: { $in: ["proof", "approved_proof"] } })
    .sort({ versionNumber: -1 }).session(session);
  const approval = newest && await ProofApproval.findOne({
    businessId: order.businessId, orderId: order._id, proofFileId: newest._id, decision: "approved",
  }).session(session);
  if (!approval || newest.category !== "approved_proof" || !newest.isApproved || !newest.isLocked) {
    throw fail("The latest proof has not been approved.", "PROOF_NOT_APPROVED");
  }
  return approval;
};

// Changes the order status and writes its history. `from` lists the statuses allowed.
const moveOrder = async ({ order, to, from, actor, reason = "", session }) => {
  if (!from.includes(order.status)) {
    throw fail("The order is not at the right stage for this.", "QUOTATION_STAGE");
  }
  if (order.status === to) return;
  const fromStatus = order.status;
  order.status = to;
  await order.save({ session });
  await OrderStatusHistory.create([{
    businessId: order.businessId, orderId: order._id, fromStatus, toStatus: to,
    actorType: "user", actorId: actor.id, actorRoles: normalizeRoles(actor.roles), reason,
  }], { session });
};

const audit = (action, order, actor, changes, reason, session) =>
  recordAudit({ actor, businessId: order.businessId, action, targetType: "Order", targetId: order._id, changes, reason, session });

const notify = async (order, userIds, type, title, message, session) => {
  for (const userId of userIds.filter(Boolean)) {
    await createNotification({
      userId, businessId: order.businessId, type, title,
      message: `Order ${order.orderNumber}: ${message}`, link: `/orders/${order._id}`, session,
    });
  }
};

const record = (quotation, order, actor, values, session) =>
  QuotationDecision.create([{
    businessId: order.businessId, orderId: order._id, quotationId: quotation._id,
    version: quotation.currentVersion, customerId: order.customerId, customerName: order.customerName,
    recordedBy: actor.id, ...values,
  }], { session });

// Creates version 1, or a new version that needs the customer's acceptance again.
export const sendQuotation = ({ actor, orderId, input }) =>
  runInTransaction(async (session) => {
    const order = await loadStaffOrder(orderId, actor, session);
    let quotation = await Quotation.findOne({ orderId: order._id }).session(session);
    refuseIfLocked(quotation);
    const approval = await approvedProof(order, session);
    const prices = priceQuotation(input, { fulfillmentMethod: order.fulfillmentMethod });

    await moveOrder({
      order, actor, session, to: S.QUOTE_SENT,
      from: [S.PROOF_APPROVED, S.QUOTE_SENT, S.QUOTE_REJECTED, S.AWAITING_PAYMENT],
    });

    if (quotation) {
      quotation.currentVersion += 1;
      quotation.status = "pending";
    } else {
      quotation = new Quotation({
        businessId: order.businessId, orderId: order._id,
        reference: `QT-${order.orderNumber}`, currentVersion: 1,
      });
    }
    await quotation.save({ session });

    const version = quotation.currentVersion;
    await QuotationVersion.create([{
      ...prices, businessId: order.businessId, orderId: order._id, quotationId: quotation._id,
      version, proofFileId: approval.proofFileId, proofVersion: approval.proofVersion, createdBy: actor.id,
    }], { session });

    await audit(AUDIT_ACTIONS.QUOTATION_SENT, order, actor, {
      version, grandTotal: prices.grandTotal,
      ...(prices.delivery?.overrideReason && { deliveryFee: prices.delivery.fee, calculatedFee: prices.delivery.calculatedFee }),
    }, prices.delivery?.overrideReason || "Quotation sent", session);
    await notify(order, [order.customerId], NOTIFICATION_TYPES.ORDER_QUOTE_SENT,
      "Quotation ready", `quotation version ${version} is ready for your review.`, session);

    return { reference: quotation.reference, version, grandTotal: prices.grandTotal };
  });

export const withdrawQuotation = ({ actor, orderId, input = {} }) =>
  runInTransaction(async (session) => {
    const order = await loadStaffOrder(orderId, actor, session);
    const quotation = await Quotation.findOne({ orderId: order._id }).session(session);
    if (quotation?.status !== "pending") {
      throw fail("Only a quotation awaiting a decision can be withdrawn.", "QUOTATION_NOT_PENDING");
    }
    const reason = checkReason(input.reason, false);
    await moveOrder({ order, actor, reason, session, from: [S.QUOTE_SENT], to: S.PROOF_APPROVED });
    quotation.status = "withdrawn";
    await quotation.save({ session });
    await record(quotation, order, actor, { decision: "withdrawn", method: "staff", reason }, session);
    await audit(AUDIT_ACTIONS.QUOTATION_WITHDRAWN, order, actor, { version: quotation.currentVersion }, reason || "Quotation withdrawn", session);
    await notify(order, [order.customerId], NOTIFICATION_TYPES.ORDER_QUOTE_WITHDRAWN,
      "Quotation withdrawn", "please wait for an updated quotation.", session);
    return { status: order.status };
  });

// For a change of size, quantity or material (D32): a new proof, then a new quotation.
export const returnToDesign = ({ actor, orderId, input = {} }) =>
  runInTransaction(async (session) => {
    const order = await loadStaffOrder(orderId, actor, session);
    const quotation = await Quotation.findOne({ orderId: order._id }).session(session);
    refuseIfLocked(quotation);
    const reason = checkReason(input.reason, true);
    await moveOrder({
      order, actor, reason, session, to: S.CHANGES_REQUESTED,
      from: [S.PROOF_APPROVED, S.QUOTE_SENT, S.QUOTE_REJECTED, S.AWAITING_PAYMENT],
    });
    if (quotation) {
      if (quotation.status === "pending") {
        await record(quotation, order, actor, { decision: "withdrawn", method: "staff", reason }, session);
      }
      quotation.status = "superseded";
      await quotation.save({ session });
    }
    await audit(AUDIT_ACTIONS.ORDER_RETURNED_TO_DESIGN, order, actor, {}, reason, session);
    await notify(order, [order.customerId], NOTIFICATION_TYPES.ORDER_QUOTE_WITHDRAWN,
      "Order returned to design", "a new proof and quotation will follow.", session);
    return { status: order.status };
  });

export const decideQuotation = ({ actor, orderId, version, input = {} }) => {
  const { decision } = input;
  if (!["accepted", "rejected"].includes(decision)) {
    throw fail("Choose accept or reject.", "DECISION_INVALID", 400);
  }
  const accepted = decision === "accepted";

  return runInTransaction(async (session) => {
    const order = await loadOrder(orderId, actor, session);
    // Account customers decide for themselves. Walk-ins: ONLY the Secretary records it.
    const inPerson = order.customerType === "walk_in" && hasRole(actor, "secretary");
    if (!inPerson && !isOrderOwner(order, actor)) throw notFound();

    const quotation = await Quotation.findOne({ orderId: order._id }).session(session);
    if (quotation?.status !== "pending" || quotation.currentVersion !== version) {
      throw fail("This quotation has changed. Reload and review it.", "QUOTATION_OUTDATED");
    }
    if (accepted && input.confirmed !== true) {
      throw fail("Confirm that the quotation, prices and payment terms are agreed.", "CONFIRMATION_REQUIRED", 400);
    }
    const reason = accepted ? "" : checkReason(input.reason, !inPerson);
    const to = accepted ? S.AWAITING_PAYMENT : S.QUOTE_REJECTED;
    await moveOrder({
      order, actor, session, to, from: [S.QUOTE_SENT],
      reason: [inPerson ? "Customer decided in person." : "", reason].join(" ").trim(),
    });
    quotation.status = decision;
    await quotation.save({ session });
    await record(quotation, order, actor, { decision, method: inPerson ? "in_person" : "online", reason }, session);
    await audit(accepted ? AUDIT_ACTIONS.QUOTATION_ACCEPTED : AUDIT_ACTIONS.QUOTATION_REJECTED,
      order, actor, { version }, reason || `Quotation ${decision}`, session);

    const secretaries = await User.find({ businessId: order.businessId, isActive: true, roles: "secretary" })
      .select("_id").session(session).lean();
    await notify(order, secretaries.map((u) => u._id).filter((id) => String(id) !== String(actor.id)),
      NOTIFICATION_TYPES.ORDER_QUOTE_DECIDED, `Quotation ${decision}`, `version ${version} was ${decision}.`, session);
    return { decision, status: to, version };
  });
};

export const getQuotationHistory = async ({ actor, orderId }) => {
  const order = await loadOrder(orderId, actor);
  if (!isStaff(actor) && !isOrderOwner(order, actor)) throw notFound();
  const quotation = await Quotation.findOne({ orderId: order._id }).lean();
  if (!quotation) return null;

  const [versions, decisions] = await Promise.all([
    QuotationVersion.find({ quotationId: quotation._id }).sort({ version: -1 })
      .select("-_id -businessId -orderId -quotationId -proofFileId -createdBy -__v").lean(),
    QuotationDecision.find({ quotationId: quotation._id }).lean(),
  ]);
  return {
    reference: quotation.reference,
    status: quotation.status,
    currentVersion: quotation.currentVersion,
    locked: Boolean(quotation.receiptSubmittedAt),
    versions: versions.map((v) => {
      const d = decisions.find((row) => row.version === v.version);
      return { ...v, decision: d ? { decision: d.decision, method: d.method, reason: d.reason, at: d.createdAt } : null };
    }),
  };
};
