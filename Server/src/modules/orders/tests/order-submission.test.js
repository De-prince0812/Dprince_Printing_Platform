import test, { before, after, mock } from "node:test";
import assert from "node:assert/strict";

import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import OrderNumberCounter from "../models/order-number-counter.model.js";
import File from "../../files/models/file.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import Notification from "../../notifications/models/notification.model.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";
import { submitDraftOrder } from "../services/order-submission.service.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import {
  newId,
  insertUser,
  makeDraft,
  makeSubmitted,
  makeFile,
} from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, OrderStatusHistory, OrderNumberCounter, File, AuditLog, Notification);
});
after(async () => {
  await dropTestDatabase();
});

// A business with a customer, two Secretaries and an Admin.
const setup = async () => {
  const businessId = newId();
  return {
    businessId,
    customer: await insertUser({ businessId, roles: ["customer"], name: "Ada Obi" }),
    secretaryA: await insertUser({ businessId, roles: ["secretary"] }),
    secretaryB: await insertUser({ businessId, roles: ["secretary"] }),
    admin: await insertUser({ businessId, roles: ["admin"] }),
  };
};

const count = (userId, type) => Notification.countDocuments({ userId, type });
const stored = (order) => Order.findById(order._id).lean();

test("a customer submits their own draft", async () => {
  const { businessId, customer } = await setup();
  const draft = await makeDraft({ businessId, customerId: customer.id });

  const result = await submitDraftOrder({ orderId: draft._id, actor: customer });

  assert.equal(result.status, "Requested");
  assert.match(result.orderNumber, /^DPR-\d{4}-000001$/);

  const saved = await stored(draft);
  assert.equal(saved.status, "Requested");
  assert.equal(saved.orderNumber, result.orderNumber);
  assert.ok(saved.submittedAt instanceof Date);

  const rows = await OrderStatusHistory.find({ orderId: draft._id }).lean();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fromStatus, "draft");
  assert.equal(rows[0].toStatus, "Requested");
  assert.deepEqual(rows[0].actorRoles, ["customer"]);

  assert.equal(
    await AuditLog.countDocuments({ targetId: draft._id, action: AUDIT_ACTIONS.ORDER_SUBMITTED }),
    1
  );
});

test("the customer and the Secretaries are notified; the Admin is not", async () => {
  const { businessId, customer, secretaryA, secretaryB, admin } = await setup();
  const draft = await makeDraft({ businessId, customerId: customer.id });
  await submitDraftOrder({ orderId: draft._id, actor: customer });

  assert.equal(await count(customer.id, NOTIFICATION_TYPES.ORDER_RECEIVED), 1);
  assert.equal(await count(secretaryA.id, NOTIFICATION_TYPES.ORDER_NEW), 1);
  assert.equal(await count(secretaryB.id, NOTIFICATION_TYPES.ORDER_NEW), 1);
  assert.equal(await count(admin.id, NOTIFICATION_TYPES.ORDER_NEW), 0);
});

test("with no ACTIVE Secretary, the Admins are told instead", async () => {
  const businessId = newId();
  const customer = await insertUser({ businessId, roles: ["customer"] });
  const inactive = await insertUser({ businessId, roles: ["secretary"], isActive: false });
  const admin = await insertUser({ businessId, roles: ["admin"] });

  const draft = await makeDraft({ businessId, customerId: customer.id });
  await submitDraftOrder({ orderId: draft._id, actor: customer });

  assert.equal(await count(inactive.id, NOTIFICATION_TYPES.ORDER_NEW), 0);
  assert.equal(await count(admin.id, NOTIFICATION_TYPES.ORDER_NEW), 1);
});

test("an invalid draft is refused and consumes no order number", async () => {
  const { businessId, customer } = await setup();
  const draft = await makeDraft({ businessId, customerId: customer.id, items: [] });

  await assert.rejects(submitDraftOrder({ orderId: draft._id, actor: customer }), (error) => {
    assert.equal(error.code, "ORDER_VALIDATION_FAILED");
    assert.ok(error.details.some((d) => d.field === "items"));
    return true;
  });
  assert.equal(await OrderNumberCounter.findOne({ businessId }), null);
  assert.equal((await stored(draft)).status, "draft");

  // Fix the draft: the first number issued is 1.
  const fixed = await Order.findById(draft._id);
  fixed.items = [{ name: "Flyers", quantity: 50 }];
  await fixed.save();
  const result = await submitDraftOrder({ orderId: draft._id, actor: customer });
  assert.match(result.orderNumber, /-000001$/);
});

test("only the owning customer can submit: everyone else gets 'not found'", async () => {
  const { businessId, customer, secretaryA } = await setup();
  const otherCustomer = await insertUser({ businessId, roles: ["customer"] });
  const outsider = await insertUser({ businessId: newId(), roles: ["secretary"] });
  const draft = await makeDraft({ businessId, customerId: customer.id });

  for (const actor of [otherCustomer, secretaryA, outsider]) {
    await assert.rejects(submitDraftOrder({ orderId: draft._id, actor }), {
      code: "ORDER_NOT_FOUND",
      statusCode: 404,
    });
  }
  assert.equal((await stored(draft)).status, "draft");
  assert.equal(await OrderNumberCounter.findOne({ businessId }), null);
});

test("an order that is already submitted cannot be submitted again", async () => {
  const { businessId, customer } = await setup();
  const order = await makeSubmitted({ businessId, customerId: customer.id });
  await assert.rejects(submitDraftOrder({ orderId: order._id, actor: customer }), {
    code: "ORDER_NOT_A_DRAFT",
  });
});

test("the customer's own uploads are linked to the order on submission", async () => {
  const { businessId, customer } = await setup();
  const file = await makeFile({ businessId, ownerId: customer.id });
  const draft = await makeDraft({ businessId, customerId: customer.id, files: [file._id] });

  const result = await submitDraftOrder({ orderId: draft._id, actor: customer });

  const linked = await File.findById(file._id).lean();
  assert.equal(String(linked.orderId), String(result._id));
});

test("files that cannot be attached stop the submission", async () => {
  const { businessId, customer } = await setup();
  const otherOwner = newId();

  const bad = {
    "another customer's file": await makeFile({ businessId, ownerId: otherOwner }),
    "a design file": await makeFile({ businessId, ownerId: customer.id, category: "design" }),
    "a file already on another order": await makeFile({
      businessId,
      ownerId: customer.id,
      orderId: newId(),
    }),
  };

  for (const [label, file] of Object.entries(bad)) {
    const draft = await makeDraft({ businessId, customerId: customer.id, files: [file._id] });
    await assert.rejects(
      submitDraftOrder({ orderId: draft._id, actor: customer }),
      (error) => error.code === "ORDER_VALIDATION_FAILED" && error.details.some((d) => d.field === "files"),
      label
    );
    assert.equal((await stored(draft)).status, "draft", label);
  }
  assert.equal(await OrderNumberCounter.findOne({ businessId }), null);
});

test("two simultaneous submissions: exactly one wins", async () => {
  const { businessId, customer, secretaryA } = await setup();
  const draft = await makeDraft({ businessId, customerId: customer.id });

  const results = await Promise.allSettled([
    submitDraftOrder({ orderId: draft._id, actor: customer }),
    submitDraftOrder({ orderId: draft._id, actor: customer }),
  ]);

  const won = results.filter((r) => r.status === "fulfilled");
  const lost = results.filter((r) => r.status === "rejected");
  assert.equal(won.length, 1);
  assert.equal(lost.length, 1);
  assert.ok(["DRAFT_SUBMISSION_CONFLICT", "ORDER_NOT_A_DRAFT"].includes(lost[0].reason.code));

  assert.equal((await stored(draft)).orderNumber, won[0].value.orderNumber);
  assert.equal((await OrderStatusHistory.find({ orderId: draft._id }).lean()).length, 1);
  assert.equal(await count(secretaryA.id, NOTIFICATION_TYPES.ORDER_NEW), 1);
});

test("a failed history write undoes everything, and the number is never reused", async () => {
  const { businessId, customer, secretaryA } = await setup();
  const file = await makeFile({ businessId, ownerId: customer.id });
  const draft = await makeDraft({ businessId, customerId: customer.id, files: [file._id] });

  mock.method(OrderStatusHistory, "create", async () => {
    throw new Error("history write failed");
  });
  try {
    await assert.rejects(submitDraftOrder({ orderId: draft._id, actor: customer }), /history write failed/);
  } finally {
    mock.restoreAll();
  }

  const after = await stored(draft);
  assert.equal(after.status, "draft");
  assert.equal(after.orderNumber, null);
  assert.equal((await File.findById(file._id).lean()).orderId, null);
  assert.equal(await count(secretaryA.id, NOTIFICATION_TYPES.ORDER_NEW), 0);

  // Number 1 was used up (a gap), so the retry gets number 2.
  const retry = await submitDraftOrder({ orderId: draft._id, actor: customer });
  assert.match(retry.orderNumber, /-000002$/);
  
  const received = await Notification.findOne({
    userId: customer.id,
    type: NOTIFICATION_TYPES.ORDER_RECEIVED,
  }).lean();
  assert.equal(received.link, `/orders/${draft._id}`);

  const staffNote = await Notification.findOne({
    userId: secretaryA.id,
    type: NOTIFICATION_TYPES.ORDER_NEW,
  }).lean();
  assert.equal(staffNote.link, null); // staff links arrive with the staff screens
});
  