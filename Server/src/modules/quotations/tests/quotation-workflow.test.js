import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Quotation from "../models/quotation.model.js";
import QuotationVersion from "../models/quotation-version.model.js";
import QuotationDecision from "../models/quotation-decision.model.js";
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
import { sendQuotation, withdrawQuotation, returnToDesign, decideQuotation, getQuotationHistory } from "../services/quotation.service.js";
import { lockQuotationForReceipt } from "../services/quotation-lock.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Quotation, QuotationVersion, QuotationDecision, ProofApproval, File, Order,
    OrderStatusHistory, OrderNumberCounter, OrderAssignment, AuditLog, Notification);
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

test("no quotation before the proof is approved", async () => {
  const { send } = await setup({ approve: false });
  await assert.rejects(send(), { code: "PROOF_NOT_APPROVED" });
});

test("staff send, only the owner accepts, and roles are enforced", async () => {
  const { orderId, customer, secretary, designer, admin, send, decide, status } = await setup();
  await assert.rejects(send(customer), { code: "ORDER_NOT_FOUND" });
  const sent = await send();
  assert.equal(sent.grandTotal, 1000000);
  assert.match(sent.reference, /^QT-DPR-/);
  assert.equal(await status(), "Quote Sent");
  for (const actor of [secretary, admin]) await assert.rejects(decide("accepted", 1, actor), { code: "ORDER_NOT_FOUND" });
  await assert.rejects(decide("accepted", 1, customer, { confirmed: false }), { code: "CONFIRMATION_REQUIRED" });
  await assert.rejects(decide("rejected", 1, customer, { reason: "" }), { code: "REASON_REQUIRED" });
  await assert.rejects(getQuotationHistory({ actor: designer, orderId }), { code: "ORDER_NOT_FOUND" });
  await decide();
  assert.equal(await status(), "Awaiting Payment");
  await assert.rejects(withdrawQuotation({ actor: secretary, orderId }), { code: "QUOTATION_NOT_PENDING" });
});

test("revisions keep history and need a new decision", async () => {
  const { orderId, customer, admin, send, decide, status } = await setup();
  await send();
  await decide("rejected");
  assert.equal((await send(admin)).version, 2);
  await assert.rejects(decide("accepted", 1), { code: "QUOTATION_OUTDATED" });
  await decide("accepted", 2);
  assert.equal((await send()).version, 3);
  assert.equal(await status(), "Quote Sent");
  const history = await getQuotationHistory({ actor: customer, orderId });
  assert.deepEqual(history.versions.map((v) => v.decision?.decision ?? null), [null, "accepted", "rejected"]);
});

test("a pending quotation can be withdrawn and sent again", async () => {
  const { orderId, secretary, send, status } = await setup();
  await send();
  await withdrawQuotation({ actor: secretary, orderId });
  assert.equal(await status(), "Proof Approved");
  assert.equal((await send()).version, 2);
});

test("returning to design needs a reason and blocks quoting until a new approval", async () => {
  const { orderId, secretary, send, decide, status } = await setup();
  await send();
  await decide();
  await assert.rejects(returnToDesign({ actor: secretary, orderId }), { code: "REASON_REQUIRED" });
  await returnToDesign({ actor: secretary, orderId, input: { reason: "Size changed" } });
  assert.equal(await status(), "Changes Requested");
  await assert.rejects(send(), { code: "QUOTATION_STAGE" });
});

test("a submitted receipt locks the quotation for every role", async () => {
  const { orderId, secretary, admin, send, decide, lock } = await setup();
  await send();
  await assert.rejects(lock(), { code: "QUOTATION_NOT_ACCEPTED" });
  await decide();
  await lock();
  for (const actor of [secretary, admin]) {
    await assert.rejects(send(actor), { code: "QUOTATION_LOCKED" });
    await assert.rejects(returnToDesign({ actor, orderId, input: { reason: "Size changed" } }), { code: "QUOTATION_LOCKED" });
  }
});

test("a revision and a receipt at the same moment cannot both succeed", async () => {
  const { send, decide, lock } = await setup();
  await send();
  await decide();
  const results = await Promise.allSettled([send(), lock()]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

test("walk-in: only the Secretary records it, and no reason is needed", async () => {
  const { orderId, customer, secretary, admin, send, decide } = await setup();
  await send();
  await Order.collection.updateOne({ _id: (await Order.findById(orderId))._id }, { $set: { customerType: "walk_in", customerId: null } });
  for (const actor of [admin, customer]) await assert.rejects(decide("rejected", 1, actor), { code: "ORDER_NOT_FOUND" });
  await decide("rejected", 1, secretary, { reason: "" });
  const row = await QuotationDecision.findOne({ orderId }).lean();
  assert.equal(row.method, "in_person");
  assert.equal(String(row.recordedBy), String(secretary.id));
});
