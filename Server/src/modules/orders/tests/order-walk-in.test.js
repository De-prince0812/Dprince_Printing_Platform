import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import OrderNumberCounter from "../models/order-number-counter.model.js";
import Service from "../../serviceCatalogue/models/service.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import Notification from "../../notifications/models/notification.model.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";
import { recordWalkInOrder } from "../services/order-walk-in.service.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, OrderStatusHistory, OrderNumberCounter, AuditLog, Notification);
});
after(async () => {
  await dropTestDatabase();
});

const goodInput = (changes = {}) => ({
  customerName: "Mr Bello",
  customerPhone: "08031234567",
  items: [{ name: "Banner", quantity: 2, specifications: [{ key: "Size", value: "2m x 1m" }] }],
  fulfillmentMethod: "pickup",
  ...changes,
});

// A raw insert of only the fields the walk-in rule reads.
const insertService = async ({ businessId, name, isActive = true }) => {
  const _id = new mongoose.Types.ObjectId();
  await Service.collection.insertOne({
    _id,
    businessId: new mongoose.Types.ObjectId(String(businessId)),
    name,
    slug: `test-${_id}`,
    isActive,
  });
  return String(_id);
};

test("a Secretary records a complete walk-in order", async () => {
  const businessId = newId();
  const secretary = await insertUser({ businessId, roles: ["secretary"] });

  // Fields a client must not control are ignored.
  const order = await recordWalkInOrder({
    actor: secretary,
    input: goodInput({ status: "Completed", orderNumber: "DPR-1999-000001", customerId: String(newId()) }),
  });

  assert.equal(order.status, "Requested");
  assert.equal(order.customerType, "walk_in");
  assert.equal(order.customerId, null);
  assert.equal(String(order.createdBy), String(secretary.id));
  assert.match(order.orderNumber, /^DPR-\d{4}-000001$/);

  const rows = await OrderStatusHistory.find({ orderId: order._id }).lean();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fromStatus, null);
  assert.equal(rows[0].toStatus, "Requested");
  assert.deepEqual(rows[0].actorRoles, ["secretary"]);

  assert.equal(
    await AuditLog.countDocuments({ targetId: order._id, action: AUDIT_ACTIONS.ORDER_WALK_IN_RECORDED }),
    1
  );
});

test("other Secretaries are told; the one who recorded it is not", async () => {
  const businessId = newId();
  const recorder = await insertUser({ businessId, roles: ["secretary"] });
  const colleague = await insertUser({ businessId, roles: ["secretary"] });
  const admin = await insertUser({ businessId, roles: ["admin"] });

  await recordWalkInOrder({ actor: recorder, input: goodInput() });

  const type = NOTIFICATION_TYPES.ORDER_NEW;
  assert.equal(await Notification.countDocuments({ userId: colleague.id, type }), 1);
  assert.equal(await Notification.countDocuments({ userId: recorder.id, type }), 0);
  assert.equal(await Notification.countDocuments({ userId: admin.id, type }), 0);
});

test("only a Secretary or the Admin can record a walk-in order", async () => {
  const businessId = newId();
  for (const roles of [["customer"], ["designer"], ["operator"], ["rider"]]) {
    const actor = await insertUser({ businessId, roles });
    await assert.rejects(recordWalkInOrder({ actor, input: goodInput() }), {
      code: "WALK_IN_FORBIDDEN",
    });
  }
  assert.equal(await Order.countDocuments({ businessId }), 0);
});

test("invalid input is refused, consumes no number, and files are not allowed", async () => {
  const businessId = newId();
  const secretary = await insertUser({ businessId, roles: ["secretary"] });

  await assert.rejects(recordWalkInOrder({ actor: secretary, input: {} }), (error) => {
    assert.equal(error.code, "ORDER_VALIDATION_FAILED");
    const fields = error.details.map((d) => d.field);
    for (const expected of ["customerName", "customerPhone", "items", "fulfillmentMethod"]) {
      assert.ok(fields.includes(expected), expected);
    }
    return true;
  });

  await assert.rejects(
    recordWalkInOrder({
      actor: secretary,
      input: goodInput({ items: [{ name: "Banner", quantity: 1, files: [String(newId())] }] }),
    }),
    (error) => error.details.some((d) => d.field === "items.0.files")
  );

  assert.equal(await OrderNumberCounter.findOne({ businessId }), null);
  assert.equal(await Order.countDocuments({ businessId }), 0);
});

test("the Admin can record a walk-in order too", async () => {
  const businessId = newId();
  const admin = await insertUser({ businessId, roles: ["admin"] });
  const order = await recordWalkInOrder({
    actor: admin,
    input: goodInput({
      fulfillmentMethod: "delivery",
      deliveryAddress: { street: "12 Ring Rd", city: "Ibadan", state: "Oyo" },
    }),
  });
  assert.equal(order.status, "Requested");
  assert.equal(order.deliveryAddress.city, "Ibadan");
});

test("a walk-in item keeps its service, with the name taken from the database", async () => {
  const businessId = newId();
  const secretary = await insertUser({ businessId, roles: ["secretary"] });
  const serviceId = await insertService({ businessId, name: "Flex Banner" });

  const order = await recordWalkInOrder({
    actor: secretary,
    input: goodInput({
      items: [{ name: "Shop sign", quantity: 1, serviceId, serviceNameSnapshot: "Fake name" }],
    }),
  });

  const saved = await Order.findById(order._id).lean();
  assert.equal(String(saved.items[0].serviceId), serviceId);
  assert.equal(saved.items[0].serviceNameSnapshot, "Flex Banner");
  assert.equal(saved.items[0].name, "Shop sign");
});

test("a blank walk-in item name defaults to the service name", async () => {
  const businessId = newId();
  const secretary = await insertUser({ businessId, roles: ["secretary"] });
  const serviceId = await insertService({ businessId, name: "Flex Banner" });

  const order = await recordWalkInOrder({
    actor: secretary,
    input: goodInput({ items: [{ name: "  ", quantity: 1, serviceId }] }),
  });

  assert.equal(order.items[0].name, "Flex Banner");
});

test("a service that cannot be used is refused and consumes no number", async () => {
  const businessId = newId();
  const secretary = await insertUser({ businessId, roles: ["secretary"] });
  const inactive = await insertService({ businessId, name: "Old", isActive: false });
  const otherBusiness = await insertService({ businessId: newId(), name: "Theirs" });

  for (const serviceId of [inactive, otherBusiness, String(newId()), "not-an-id"]) {
    await assert.rejects(
      recordWalkInOrder({
        actor: secretary,
        input: goodInput({ items: [{ name: "Banner", quantity: 1, serviceId }] }),
      }),
      (error) =>
        error.code === "ORDER_VALIDATION_FAILED" &&
        error.details.some((d) => d.field === "items.0.serviceId"),
      serviceId
    );
  }

  assert.equal(await OrderNumberCounter.findOne({ businessId }), null);
  assert.equal(await Order.countDocuments({ businessId }), 0);
});