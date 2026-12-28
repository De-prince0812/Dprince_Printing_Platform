import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import File from "../../files/models/file.model.js";
import Order from "../../orders/models/order.model.js";
import OrderStatusHistory from "../../orders/models/order-status-history.model.js";
import OrderNumberCounter from "../../orders/models/order-number-counter.model.js";
import OrderAssignment from "../../orderAssignments/models/order-assignment.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import Notification from "../../notifications/models/notification.model.js";
import { createOrderDraft } from "../../orders/services/order-draft.service.js";
import { submitDraftOrder } from "../../orders/services/order-submission.service.js";
import { transitionOrder } from "../../orders/services/order-transition.service.js";
import { assignStaff, startDesign } from "../../orderAssignments/services/order-assignment.service.js";
import { canAccessFile } from "../../files/services/file-access.service.js";
import { isCustomerOrderFile } from "../../files/services/customer-order-file.service.js";
import { sendProof, listProofs } from "../services/proof.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(File, Order, OrderStatusHistory, OrderNumberCounter, OrderAssignment, AuditLog, Notification);
});
after(async () => {
  await dropTestDatabase();
});

// Stands in for cloud storage.
const store = ({ user, record }) =>
  File.create({
    businessId: user.businessId,
    uploadedBy: user.id,
    originalFilename: "proof.pdf",
    fileFormat: "pdf",
    mimeType: "application/pdf",
    sizeBytes: 100,
    storagePublicId: `test/${newId()}`,
    resourceType: "raw",
    ...record,
  });

const setup = async () => {
  const businessId = newId();
  const make = (role) => insertUser({ businessId, roles: [role] });
  const [customer, secretary, designer, other] = await Promise.all(
    ["customer", "secretary", "designer", "designer"].map(make)
  );
  const draft = await createOrderDraft({
    actor: customer,
    input: { customerName: "Ada", customerPhone: "08031234567", items: [{ name: "Banner", quantity: 1 }], fulfillmentMethod: "pickup" },
  });
  const orderId = String(draft._id);
  await submitDraftOrder({ orderId, actor: customer });
  await assignStaff({ actor: secretary, orderId, staffId: String(designer.id), role: "designer" });
  const send = (actor = designer) => sendProof({ actor, orderId, file: {}, store });
  return { orderId, customer, designer, other, send };
};

test("the assigned designer sends a proof that the customer can open", async () => {
  const { orderId, customer, designer, other, send } = await setup();
  await startDesign({ actor: designer, orderId });
  await assert.rejects(send(other), { code: "ORDER_NOT_FOUND" });
  const { id, version } = await send();
  assert.equal(version, 1);
  assert.equal((await Order.findById(orderId).lean()).status, "Proof Sent");
  const file = await File.findById(id).lean();
  assert.equal(await canAccessFile({ user: customer, file, action: "download", isCustomerOrderFile }), true);
});

test("a proof cannot be sent before design starts", async () => {
  const { orderId, send } = await setup();
  await assert.rejects(send(), { code: "PROOF_STAGE" });
  assert.equal(await File.countDocuments({ orderId }), 0);
});

test("a revision becomes version 2 in the same group", async () => {
  const { orderId, customer, designer, send } = await setup();
  await startDesign({ actor: designer, orderId });
  await send();
  await transitionOrder({ orderId, actor: customer, toStatus: "Changes Requested", reason: "Wrong date" });
  await startDesign({ actor: designer, orderId });
  assert.equal((await send()).version, 2);
  assert.deepEqual((await listProofs({ actor: customer, orderId })).map((p) => p.version), [2, 1]);
  assert.equal(new Set((await File.find({ orderId }).lean()).map((f) => String(f.versionGroupId))).size, 1);
});

test("the order check accepts only the customer's own submitted registered order", async () => {
  const { orderId, customer, designer, send } = await setup();
  await startDesign({ actor: designer, orderId });
  const { id } = await send();
  const file = await File.findById(id).lean();
  const check = (user = customer, target = file) =>
    isCustomerOrderFile({ user, file: target, orderId: target.orderId });

  assert.equal(await check(), true);

  const stranger = { id: String(newId()), businessId: customer.businessId, roles: ["customer"] };
  assert.equal(await check(stranger, { ...file, ownerId: stranger.id }), false);
  assert.equal(await check({ id: customer.id, businessId: newId(), roles: ["customer"] }), false);
  assert.equal(await check(customer, { ...file, orderId: newId() }), false);

  // Written straight to the collection to create states the app would not allow.
  const order = await Order.findById(orderId).lean();
  const set = (values) => Order.collection.updateOne({ _id: order._id }, { $set: values });
  await set({ submittedAt: null });
  assert.equal(await check(), false);
  await set({ submittedAt: order.submittedAt, customerType: "walk_in" });
  assert.equal(await check(), false);
});
