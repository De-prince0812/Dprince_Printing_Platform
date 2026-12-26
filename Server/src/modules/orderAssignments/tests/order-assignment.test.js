import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import OrderAssignment from "../models/order-assignment.model.js";
import Order from "../../orders/models/order.model.js";
import OrderStatusHistory from "../../orders/models/order-status-history.model.js";
import OrderNumberCounter from "../../orders/models/order-number-counter.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import Notification from "../../notifications/models/notification.model.js";
import User from "../../users/models/user.model.js";
import { recordWalkInOrder } from "../../orders/services/order-walk-in.service.js";
import { getOrderDetail } from "../../orders/services/order-query.service.js";
import { assignStaff, startDesign, isAssigned } from "../services/order-assignment.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(OrderAssignment, Order, OrderStatusHistory, OrderNumberCounter, AuditLog, Notification);
});
after(async () => {
  await dropTestDatabase();
});

const setup = async () => {
  const businessId = newId();
  const make = (role) => insertUser({ businessId, roles: [role] });
  const [secretary, designer, other] = await Promise.all([make("secretary"), make("designer"), make("designer")]);
  const order = await recordWalkInOrder({
    actor: secretary,
    input: { customerName: "Mr Bello", customerPhone: "08031234567", items: [{ name: "Banner", quantity: 1 }], fulfillmentMethod: "pickup" },
  });
  const give = (staff, actor = secretary) =>
    assignStaff({ actor, orderId: String(order._id), staffId: String(staff.id), role: "designer" });
  return { order, secretary, designer, other, give, orderId: String(order._id) };
};

test("assigning lets that designer see the order, and leaves it Requested", async () => {
  const { designer, other, give, orderId } = await setup();
  await assert.rejects(getOrderDetail({ actor: designer, orderId }), { code: "ORDER_NOT_FOUND" });
  await give(designer);
  assert.equal((await getOrderDetail({ actor: designer, orderId })).status, "Requested");
  await assert.rejects(getOrderDetail({ actor: other, orderId }), { code: "ORDER_NOT_FOUND" });
  assert.equal(await Notification.countDocuments({ userId: designer.id }), 1);
});

test("reassigning ends the old record and removes its access", async () => {
  const { designer, other, give, orderId } = await setup();
  await give(designer);
  await give(other);
  assert.equal(await OrderAssignment.countDocuments({ orderId }), 2);
  assert.equal(await isAssigned({ user: designer, orderId, role: "designer" }), false);
  assert.equal(await isAssigned({ user: other, orderId, role: "designer" }), true);
});

test("only managers assign, and only active designers can be chosen", async () => {
  const { designer, other, give } = await setup();
  await assert.rejects(give(other, designer), { code: "ASSIGNMENT_FORBIDDEN" });
  await User.collection.updateMany({ roles: "designer" }, { $set: { isActive: false } });
  await assert.rejects(give(designer), { code: "ASSIGNEE_INVALID" });
});

test("only the assigned designer can start design", async () => {
  const { designer, other, give, orderId } = await setup();
  await give(designer);
  await assert.rejects(startDesign({ actor: other, orderId }), { code: "ORDER_NOT_FOUND" });
  await startDesign({ actor: designer, orderId });
  assert.equal((await Order.findById(orderId).lean()).status, "In Design");
});
