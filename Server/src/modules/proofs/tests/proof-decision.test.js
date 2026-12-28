import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import ProofApproval from "../models/proof-approval.model.js";
import File from "../../files/models/file.model.js";
import Order from "../../orders/models/order.model.js";
import OrderStatusHistory from "../../orders/models/order-status-history.model.js";
import OrderNumberCounter from "../../orders/models/order-number-counter.model.js";
import OrderAssignment from "../../orderAssignments/models/order-assignment.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import Notification from "../../notifications/models/notification.model.js";
import { recordWalkInOrder } from "../../orders/services/order-walk-in.service.js";
import { assignStaff, startDesign } from "../../orderAssignments/services/order-assignment.service.js";
import { canAccessFile } from "../../files/services/file-access.service.js";
import { sendProof, listProofs, isInPersonReview } from "../services/proof.service.js";
import { decideProof } from "../services/proof-decision.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(ProofApproval, File, Order, OrderStatusHistory, OrderNumberCounter, OrderAssignment, AuditLog, Notification);
});
after(async () => {
  await dropTestDatabase();
});

const store = ({ user, record }) =>
  File.create({
    businessId: user.businessId, uploadedBy: user.id, originalFilename: "proof.pdf",
    fileFormat: "pdf", mimeType: "application/pdf", sizeBytes: 100,
    storagePublicId: `test/${newId()}`, resourceType: "raw", ...record,
  });

const setup = async () => {
  const businessId = newId();
  const make = (role) => insertUser({ businessId, roles: [role] });
  const [secretary, designer, admin] = await Promise.all(["secretary", "designer", "admin"].map(make));
  const order = await recordWalkInOrder({
    actor: secretary,
    input: { customerName: "Mr Bello", customerPhone: "08031234567", items: [{ name: "Banner", quantity: 1 }], fulfillmentMethod: "pickup" },
  });
  const orderId = String(order._id);
  await assignStaff({ actor: secretary, orderId, staffId: String(designer.id), role: "designer" });
  await startDesign({ actor: designer, orderId });
  const { id: proofId } = await sendProof({ actor: designer, orderId, file: {}, store });
  const decide = (actor, input) => decideProof({ actor, orderId, proofId, input });
  const opens = async () =>
    canAccessFile({ user: secretary, file: await File.findById(proofId).lean(), action: "view", isInPersonReview });
  return { orderId, proofId, secretary, designer, admin, decide, opens };
};

test("the Secretary records a walk-in approval, which locks that exact proof", async () => {
  const { proofId, secretary, decide, opens } = await setup();
  assert.equal(await opens(), true);
  await decide(secretary, { decision: "approved", confirmed: true });
  const file = await File.findById(proofId).lean();
  assert.equal(file.category, "approved_proof");
  assert.equal(file.isLocked, true);
  assert.equal(file.approvedBy, null);
  const record = await ProofApproval.findOne({ proofFileId: proofId }).lean();
  assert.equal(record.method, "in_person");
  assert.equal(record.customerName, "Mr Bello");
  assert.equal(String(record.recordedBy), String(secretary.id));
});

test("nobody else can record a walk-in decision", async () => {
  const { designer, admin, decide } = await setup();
  for (const actor of [designer, admin]) {
    await assert.rejects(decide(actor, { decision: "approved", confirmed: true }), { code: "ORDER_NOT_FOUND" });
  }
  assert.equal(await ProofApproval.countDocuments({ recordedBy: designer.id }), 0);
});

test("changes need a reason, and approval needs confirmation", async () => {
  const { orderId, secretary, decide, opens } = await setup();
  await assert.rejects(decide(secretary, { decision: "changes_requested" }), { code: "REASON_REQUIRED" });
  await assert.rejects(decide(secretary, { decision: "approved" }), { code: "CONFIRMATION_REQUIRED" });
  await decide(secretary, { decision: "changes_requested", reason: "Wrong phone number" });
  assert.equal((await Order.findById(orderId).lean()).status, "Changes Requested");
  assert.equal(await opens(), false);
});

test("a decision cannot be repeated or altered", async () => {
  const { secretary, decide } = await setup();
  await decide(secretary, { decision: "approved", confirmed: true });
  await assert.rejects(decide(secretary, { decision: "approved", confirmed: true }), { code: "DECISION_STAGE" });
  await assert.rejects(ProofApproval.updateOne({}, { reason: "edited" }), /cannot be changed/);
});

test("the Secretary still sees the proof after it is approved", async () => {
  const { orderId, secretary, decide } = await setup();
  await decide(secretary, { decision: "approved", confirmed: true });
  const proofs = await listProofs({ actor: secretary, orderId });
  assert.deepEqual(proofs.map((p) => [p.version, p.approved]), [[1, true]]);
  await assert.rejects(listProofs({ actor: { ...secretary, id: secretary.id, businessId: newId(), roles: ["secretary"] }, orderId }),
    { code: "ORDER_NOT_FOUND" });
});
