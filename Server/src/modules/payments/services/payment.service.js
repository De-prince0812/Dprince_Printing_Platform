import Payment, { PAYMENT_STATUSES as P } from "../models/payment.model.js";
import BankAccount from "../models/bank-account.model.js";
import Quotation from "../../quotations/models/quotation.model.js";
import QuotationVersion from "../../quotations/models/quotation-version.model.js";
import { lockQuotationForReceipt } from "../../quotations/services/quotation-lock.service.js";
import File from "../../files/models/file.model.js";
import { storeUploadedFile, discardUnsentStoredFile } from "../../files/services/file-storage.service.js";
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

const fail = (message, code = "PAYMENT_INVALID", status = 400) => new OrderRuleError(message, code, status);
const notFound = () => fail("Order not found.", "ORDER_NOT_FOUND", 404);
const has = (actor, role) => normalizeRoles(actor?.roles).includes(role);

const loadOrder = async (orderId, actor) => {
  if (!looksLikeObjectId(orderId)) throw notFound();
  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).lean();
  if (!order || order.status === S.DRAFT) throw notFound();
  return order;
};

const words = (name) => String(name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Same words in any order; extra middle names are fine. A mismatch goes to the Admin (D95).
export const namesMatch = (sender, customer) => {
  const [short, long] = [words(sender), words(customer)].sort((a, b) => a.length - b.length);
  if (short.length < 2) return short.length === long.length && short[0] === long[0];
  return short.every((word) => long.includes(word));
};

const readInput = (input) => {
  const need = (field, label, max = 100) => {
    const value = typeof input[field] === "string" ? input[field].trim() : "";
    if (!value || value.length > max) throw fail(`Enter the ${label}.`);
    return value;
  };
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000_000_000) throw fail("Enter the amount transferred.");
  const quotationVersion = Number(input.quotationVersion);
  const senderAccountNumber = need("senderAccountNumber", "sender's account number");
  if (!/^\d{10}$/.test(senderAccountNumber)) throw fail("The sender's account number has 10 digits.");
  const transactionReference = need("transactionReference", "transaction reference or session ID");
  const transferDate = new Date(`${need("transferDate", "transfer date", 10)}T00:00:00+01:00`); // Lagos
  if (Number.isNaN(transferDate.getTime()) || transferDate > new Date()) throw fail("The transfer date cannot be in the future.");
  if (!looksLikeObjectId(input.accountId)) throw fail("Choose the account you paid into.");
  return {
    amount, quotationVersion, senderAccountNumber, transactionReference, transferDate,
    transactionKey: transactionReference.replace(/\s+/g, "").toUpperCase(),
    senderBank: need("senderBank", "sending bank"),
    senderName: need("senderName", "sender's account name", 150),
  };
};

const duplicate = () => fail("This transaction reference has already been submitted.", "PAYMENT_DUPLICATE", 409);

// `store` is replaceable so tests never touch cloud storage.
export const submitPayment = async ({ actor, orderId, input = {}, file, store = storeUploadedFile }) => {
  const order = await loadOrder(orderId, actor);
  const walkIn = order.customerType === "walk_in" && has(actor, "secretary");
  if (!walkIn && !isOrderOwner(order, actor)) throw notFound();

  const details = readInput(input);
  if (!file) throw fail("Attach the transfer receipt.", "RECEIPT_REQUIRED");
  if (!/\.(jpe?g|png|pdf)$/i.test(file.originalname ?? "")) throw fail("The receipt must be a JPG, PNG or PDF file.");
  const account = await BankAccount.findOne({ _id: input.accountId, businessId: actor.businessId, isActive: true }).lean();
  if (!account) throw fail("That receiving account is not available. Reload and try again.");
  // Checked here to avoid a pointless upload; the unique index is the real guard.
  if (await Payment.exists({ businessId: actor.businessId, transactionKey: details.transactionKey, holdsReference: true })) {
    throw duplicate();
  }

  const stored = await store({
    user: actor, file,
    record: { category: "transfer_receipt", ownerId: order.customerId ?? actor.id },
  });

  try {
    return await runInTransaction(async (session) => {
      const lock = await lockQuotationForReceipt({ actor, orderId: order._id, version: details.quotationVersion, session });
      const fresh = await Order.findById(order._id).session(session);
      const count = await Payment.countDocuments({ orderId: fresh._id }).session(session);

      const [payment] = await Payment.create([{
        ...details,
        businessId: fresh.businessId, orderId: fresh._id,
        reference: `PAY-${fresh.orderNumber}-${count + 1}`,
        quotationId: lock.quotationId, quotationReference: lock.reference, quotationVersion: lock.version,
        customerId: fresh.customerId, customerName: fresh.customerName,
        receivingAccount: { bankName: account.bankName, accountName: account.accountName, accountNumber: account.accountNumber },
        receiptFileId: stored._id, submittedBy: actor.id,
        nameMatches: namesMatch(details.senderName, fresh.customerName),
      }], { session });

      const receipt = await File.findById(stored._id).session(session);
      receipt.orderId = fresh._id;
      await receipt.save({ session });

      if (fresh.status === S.AWAITING_PAYMENT) {
        fresh.status = S.PAYMENT_SUBMITTED;
        await fresh.save({ session });
        await OrderStatusHistory.create([{
          businessId: fresh.businessId, orderId: fresh._id, fromStatus: S.AWAITING_PAYMENT, toStatus: S.PAYMENT_SUBMITTED,
          actorType: "user", actorId: actor.id, actorRoles: normalizeRoles(actor.roles), reason: "",
        }], { session });
      }

      await recordAudit({
        actor, businessId: fresh.businessId, action: AUDIT_ACTIONS.PAYMENT_SUBMITTED,
        targetType: "Payment", targetId: payment._id,
        changes: { reference: payment.reference, amount: payment.amount }, reason: "Transfer receipt submitted", session,
      });

      const secretaries = await User.find({ businessId: fresh.businessId, isActive: true, roles: "secretary" })
        .select("_id").session(session).lean();
      const recipients = [fresh.customerId, ...secretaries.map((u) => u._id)]
        .filter((userId) => userId && (String(userId) !== String(actor.id) || String(userId) === String(fresh.customerId)));
      for (const userId of recipients) {
        await createNotification({
          userId, businessId: fresh.businessId, type: NOTIFICATION_TYPES.ORDER_PAYMENT_SUBMITTED,
          title: "Payment awaiting verification",
          message: `Order ${fresh.orderNumber}: ${payment.reference} was submitted.`,
          link: `/orders/${fresh._id}`, session,
        });
      }
      return { reference: payment.reference, status: payment.status };
    });
  } catch (error) {
    try {
      await discardUnsentStoredFile({
        fileId: stored._id, businessId: order.businessId, uploaderId: actor.id, category: "transfer_receipt",
      });
    } catch (cleanupError) {
      console.error("[payments] Failed to clean up an unsent receipt:", cleanupError?.message);
    }
    if (error?.code === 11000) throw duplicate();
    throw error;
  }
};

export const listPayments = async ({ actor, orderId }) => {
  const order = await loadOrder(orderId, actor);
  if (!has(actor, "secretary") && !has(actor, "admin") && !isOrderOwner(order, actor)) throw notFound();

  const [payments, quotation] = await Promise.all([
    Payment.find({ orderId: order._id }).sort({ submittedAt: 1 }).lean(),
    Quotation.findOne({ orderId: order._id }).lean(),
  ]);
  const version = quotation?.status === "accepted"
    ? await QuotationVersion.findOne({ quotationId: quotation._id, version: quotation.currentVersion }).lean()
    : null;
  const total = (status) => payments.filter((p) => p.status === status).reduce((sum, p) => sum + p.amount, 0);
  const due = version?.grandTotal ?? null;

  return {
    quotationVersion: version?.version ?? null,
    due,
    verified: total(P.VERIFIED),
    pending: total(P.PENDING),
    outstanding: due === null ? null : Math.max(due - total(P.VERIFIED), 0),
    payments: payments.map((p) => ({
      id: String(p._id), reference: p.reference, amount: p.amount, status: p.status, submittedAt: p.submittedAt,
      transferDate: p.transferDate, senderBank: p.senderBank, senderName: p.senderName,
      senderAccountNumber: p.senderAccountNumber, transactionReference: p.transactionReference,
      receivingAccount: p.receivingAccount, receiptFileId: String(p.receiptFileId),
      ...(!isOrderOwner(order, actor) && { nameMatches: p.nameMatches }),
    })),
  };
};
