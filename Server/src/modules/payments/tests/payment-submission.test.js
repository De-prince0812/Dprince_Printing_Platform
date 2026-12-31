import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Quotation from "../../quotations/models/quotation.model.js";
import QuotationVersion from "../../quotations/models/quotation-version.model.js";
import QuotationDecision from "../../quotations/models/quotation-decision.model.js";
import ProofApproval from "../../proofs/models/proof-approval.model.js";
import File from "../../files/models/file.model.js";
import Order from "../../orders/models/order.model.js";
import OrderStatusHistory from "../../orders/models/order-status-history.model.js";
import OrderNumberCounter from "../../orders/models/order-number-counter.model.js";
import OrderAssignment from "../../orderAssignments/models/order-assignment.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import Notification from "../../notifications/models/notification.model.js";
import { createOrderDraft } from "../../orders/services/order-draft.service.js";
import { submitDraftOrder } from "../../orders/services/order-submission.service.js";
import { assignStaff, startDesign } from "../../orderAssignments/services/order-assignment.service.js";
import { sendProof } from "../../proofs/services/proof.service.js";
import { decideProof } from "../../proofs/services/proof-decision.service.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { sendQuotation, withdrawQuotation, returnToDesign, decideQuotation, getQuotationHistory } from "../../quotations/services/quotation.service.js";
import { lockQuotationForReceipt } from "../../quotations/services/quotation-lock.service.js";
import Payment from "../../payments/models/payment.model.js";
import BankAccount from "../../payments/models/bank-account.model.js";
import { saveAccount, listAccounts } from "../../payments/services/bank-account.service.js";
import { submitPayment, listPayments, namesMatch } from "../../payments/services/payment.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Quotation, QuotationVersion, QuotationDecision, ProofApproval, File, Order,
    OrderStatusHistory, OrderNumberCounter, OrderAssignment, AuditLog, Notification,
    Payment, BankAccount);
});
after(async () => {
  await dropTestDatabase();
});

const store = ({ user, record }) =>
  File.create({
    businessId: user.businessId, uploadedBy: user.id, originalFilename: "proof.pdf", fileFormat: "pdf",
    mimeType: "application/pdf", sizeBytes: 100, storagePublicId: `test/${newId()}`, resourceType: "raw", ...record,
  });

const input = { items: [{ description: "Banner", quantity: 2, unitPrice: 500000 }] };

// A registered pickup order, optionally with its proof approved.
const setup = async ({ approve = true } = {}) => {
  const businessId = newId();
  const make = (role) => insertUser({ businessId, roles: [role] });
  const [customer, secretary, designer, admin] = await Promise.all(["customer", "secretary", "designer", "admin"].map(make));
  const draft = await createOrderDraft({
    actor: customer,
    input: { customerName: "Ada", customerPhone: "08031234567", items: [{ name: "Banner", quantity: 2 }], fulfillmentMethod: "pickup" },
  });
  const orderId = String(draft._id);
  await submitDraftOrder({ orderId, actor: customer });
  await assignStaff({ actor: secretary, orderId, staffId: String(designer.id), role: "designer" });
  await startDesign({ actor: designer, orderId });
  const { id } = await sendProof({ actor: designer, orderId, file: {}, store });
  if (approve) await decideProof({ actor: customer, orderId, proofId: id, input: { decision: "approved", confirmed: true } });

  const send = (actor = secretary) => sendQuotation({ actor, orderId, input });
  const decide = (decision = "accepted", version = 1, actor = customer, extra = {}) =>
    decideQuotation({ actor, orderId, version, input: { decision, confirmed: true, reason: "Too costly", ...extra } });
  const lock = (version = 1) => runInTransaction((session) => lockQuotationForReceipt({ actor: customer, orderId, version, session }));
  const status = async () => (await Order.findById(orderId).lean()).status;
  return { orderId, customer, secretary, designer, admin, send, decide, lock, status };
};

const receipt = { originalname: "receipt.pdf" };

// An accepted quotation of ₦10,000 and one receiving account.
const ready = async () => {
  const base = await setup();
  await base.send();
  await base.decide();
  const account = await saveAccount({ actor: base.admin, input: { bankName: "GTBank", accountName: "DPrince", accountNumber: "0123456789" } });
  const pay = (extra = {}, actor = base.customer) => submitPayment({
    actor, orderId: base.orderId, file: receipt, store,
    input: { accountId: account.id, quotationVersion: "1", amount: "600000", senderBank: "Access", senderName: "Ada Okafor",
      senderAccountNumber: "1111111111", transactionReference: "REF 001", transferDate: "2026-01-05", ...extra },
  });
  return { ...base, account, pay };
};

test("names match in any order, but a different person does not", () => {
  assert.equal(namesMatch("OKAFOR ADA CHIOMA", "Ada Okafor"), true);
  assert.equal(namesMatch("Ada", "Ada Okafor"), false);
  assert.equal(namesMatch("Bola Ade", "Ada Okafor"), false);
});

test("only the Admin manages accounts, and others see active ones", async () => {
  const { admin, secretary, customer, account } = await ready();
  await assert.rejects(saveAccount({ actor: secretary, input: {} }), { statusCode: 403 });
  await assert.rejects(saveAccount({ actor: admin, input: { bankName: "A", accountName: "B", accountNumber: "12" } }), { code: "BANK_ACCOUNT_INVALID" });
  await saveAccount({ actor: admin, accountId: account.id, input: { isActive: false } });
  assert.equal((await listAccounts({ actor: customer })).length, 0);
  assert.equal((await listAccounts({ actor: admin })).length, 1);
});

test("two transfers are recorded separately and keep the account as it was", async () => {
  const { orderId, customer, designer, admin, account, pay, status, send } = await ready();
  await pay();
  await saveAccount({ actor: admin, accountId: account.id, input: { accountName: "Renamed" } });
  await pay({ transactionReference: "REF 002", amount: "400000" });
  assert.equal(await status(), "Payment Submitted");
  const ledger = await listPayments({ actor: customer, orderId });
  assert.deepEqual([ledger.due, ledger.verified, ledger.pending, ledger.outstanding], [1000000, 0, 1000000, 1000000]);
  assert.equal(ledger.payments[0].receivingAccount.accountName, "DPrince");
  assert.match(ledger.payments[1].reference, /-2$/);
  await assert.rejects(listPayments({ actor: designer, orderId }), { code: "ORDER_NOT_FOUND" });
  await assert.rejects(send(), { code: "QUOTATION_LOCKED" });
});

test("a repeated bank reference, another person and a changed record are refused", async () => {
  const { designer, secretary, pay } = await ready();
  await assert.rejects(pay({}, secretary), { code: "ORDER_NOT_FOUND" });
  await assert.rejects(pay({}, designer), { code: "ORDER_NOT_FOUND" });
  await pay();
  await assert.rejects(pay({ transactionReference: "ref001" }), { code: "PAYMENT_DUPLICATE" });
  const row = await Payment.findOne({ transactionKey: "REF001" });
  await assert.rejects(Payment.updateOne({ _id: row._id }, { amount: 1 }));
  await assert.rejects(Payment.deleteOne({ _id: row._id }));
});

test("no payment before the quotation is accepted, and the upload is cleaned up", async () => {
  const { orderId, customer, admin, send } = await setup();
  await send();
  const account = await saveAccount({ actor: admin, input: { bankName: "GTBank", accountName: "DPrince", accountNumber: "0123456789" } });
  await assert.rejects(submitPayment({ actor: customer, orderId, file: receipt, store, input: {
    accountId: account.id, quotationVersion: "1", amount: "1", senderBank: "A", senderName: "Ada", senderAccountNumber: "1111111111",
    transactionReference: "X1", transferDate: "2026-01-05" } }), { code: "QUOTATION_NOT_ACCEPTED" });
  assert.equal(await File.countDocuments({ category: "transfer_receipt", businessId: customer.businessId }), 0);
});

test("the Secretary records a walk-in transfer", async () => {
  const { orderId, secretary, pay } = await ready();
  await Order.collection.updateOne({ _id: (await Order.findById(orderId))._id }, { $set: { customerType: "walk_in", customerId: null } });
  assert.equal((await pay({}, secretary)).status, "PENDING_VERIFICATION");
});
