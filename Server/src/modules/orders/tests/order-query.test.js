import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import { listOrders, getOrderDetail } from "../services/order-query.service.js";
import { cancelOrder } from "../services/order-cancel.service.js";
import { toPublicOrder } from "../order-presenter.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId, insertUser, makeDraft, makeSubmitted } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, OrderStatusHistory, AuditLog);
});
after(async () => {
  await dropTestDatabase();
});

const setup = async () => {
  const businessId = newId();
  return {
    businessId,
    customer: await insertUser({ businessId, roles: ["customer"], name: "Ada Obi" }),
    other: await insertUser({ businessId, roles: ["customer"], name: "Bola Eze" }),
    secretary: await insertUser({ businessId, roles: ["secretary"], name: "Sade Secretary" }),
    admin: await insertUser({ businessId, roles: ["admin"], name: "Olu Admin" }),
    designer: await insertUser({ businessId, roles: ["designer"], name: "Dayo Designer" }),
    rider: await insertUser({ businessId, roles: ["rider"], name: "Rafi Rider" }),
  };
};

const walkInChanges = () => ({ customerType: "walk_in", customerId: null, createdBy: newId() });
const notFound = { code: "ORDER_NOT_FOUND", statusCode: 404 };

test("a customer lists their own orders, with paging and a status filter", async () => {
  const s = await setup();
  await makeDraft({ businessId: s.businessId, customerId: s.customer.id });
  for (let i = 0; i < 3; i += 1) await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });
  await makeSubmitted({ businessId: s.businessId, customerId: s.other.id });

  const all = await listOrders({ actor: s.customer, query: {} });
  assert.equal(all.pagination.total, 4);
  assert.equal(all.orders.length, 4);

  const page2 = await listOrders({ actor: s.customer, query: { page: "2", limit: "3" } });
  assert.equal(page2.orders.length, 1);
  assert.equal(page2.pagination.totalPages, 2);

  const drafts = await listOrders({ actor: s.customer, query: { status: "draft" } });
  assert.equal(drafts.orders.length, 1);
  assert.equal(drafts.orders[0].status, "draft");

  const clamped = await listOrders({ actor: s.customer, query: { limit: "1000" } });
  assert.equal(clamped.pagination.limit, 50);
});

test("the Secretary and Admin list submitted orders only; others list none", async () => {
  const s = await setup();
  await makeDraft({ businessId: s.businessId, customerId: s.customer.id });
  await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });
  await makeSubmitted({ businessId: s.businessId, customerId: s.other.id });
  await makeSubmitted({ businessId: s.businessId, changes: walkInChanges() });

  for (const actor of [s.secretary, s.admin]) {
    const result = await listOrders({ actor, query: {} });
    assert.equal(result.pagination.total, 3);
    assert.ok(result.orders.every((o) => o.status !== "draft"));
  }
  for (const actor of [s.designer, s.rider]) {
    assert.equal((await listOrders({ actor, query: {} })).pagination.total, 0);
  }
});

test("an invalid status filter is refused", async () => {
  const s = await setup();
  await assert.rejects(listOrders({ actor: s.customer, query: { status: "Flying" } }), {
    code: "INVALID_STATUS_FILTER",
    statusCode: 400,
  });
});

test("the customer sees role labels in the history; staff see names", async () => {
  const s = await setup();
  const order = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id, status: "In Design" });
  const base = { businessId: s.businessId, orderId: order._id, actorType: "user" };
  await OrderStatusHistory.create([
    { ...base, fromStatus: "draft", toStatus: "Requested", actorId: s.customer.id, actorRoles: ["customer"] },
    { ...base, fromStatus: "Requested", toStatus: "In Design", actorId: s.designer.id, actorRoles: ["designer"] },
  ]);

  const mine = await getOrderDetail({ actor: s.customer, orderId: order._id });
  assert.equal(mine.statusHistory.length, 2);
  assert.equal(mine.statusHistory[0].fromStatus, "draft");
  assert.equal(mine.statusHistory[0].actor.label, "Customer");
  assert.equal(mine.statusHistory[1].actor.label, "Designer");
  assert.equal(mine.statusHistory[1].actor.name, undefined);
  assert.ok(!JSON.stringify(mine).includes("Dayo Designer"));

  const staff = await getOrderDetail({ actor: s.secretary, orderId: order._id });
  assert.equal(staff.statusHistory[1].actor.name, "Dayo Designer");
  assert.deepEqual(staff.statusHistory[1].actor.roles, ["designer"]);
  assert.ok(staff.customerId);
});

test("an order you may not see is 'not found'", async () => {
  const s = await setup();
  const mine = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });
  const draft = await makeDraft({ businessId: s.businessId, customerId: s.customer.id });
  const walkIn = await makeSubmitted({ businessId: s.businessId, changes: walkInChanges() });
  const outsider = await insertUser({ businessId: newId(), roles: ["admin"] });

  await assert.rejects(getOrderDetail({ actor: s.other, orderId: mine._id }), notFound);
  await assert.rejects(getOrderDetail({ actor: outsider, orderId: mine._id }), notFound);
  await assert.rejects(getOrderDetail({ actor: s.secretary, orderId: draft._id }), notFound);
  await assert.rejects(getOrderDetail({ actor: s.designer, orderId: mine._id }), notFound);
  await assert.rejects(getOrderDetail({ actor: s.customer, orderId: walkIn._id }), notFound);
  await assert.rejects(getOrderDetail({ actor: s.customer, orderId: "nope" }), notFound);
  await assert.rejects(getOrderDetail({ actor: s.customer, orderId: newId() }), notFound);
});

test("internal fields are hidden from customers", async () => {
  const s = await setup();
  const doc = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });

  const asCustomer = toPublicOrder(doc, { isStaff: false });
  assert.equal("createdBy" in asCustomer, false);
  assert.equal("customerId" in asCustomer, false);
  assert.equal(asCustomer.items[0].name, "Business cards");

  const asStaff = toPublicOrder(doc, { isStaff: true });
  assert.equal(String(asStaff.customerId), String(s.customer.id));
  assert.equal(String(asStaff.createdBy), String(s.customer.id));
});

test("a customer cancels their own Requested order, and a reason is required", async () => {
  const s = await setup();
  const order = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });

  await assert.rejects(cancelOrder({ actor: s.customer, orderId: order._id, reason: "  " }), {
    code: "TRANSITION_REASON_REQUIRED",
  });
  assert.equal((await Order.findById(order._id).lean()).status, "Requested");

  const result = await cancelOrder({ actor: s.customer, orderId: order._id, reason: "Changed my mind" });
  assert.equal(result.status, "Cancelled");

  const rows = await OrderStatusHistory.find({ orderId: order._id }).lean();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, "Changed my mind");
});

test("the Secretary and Admin can cancel; others cannot even see the order", async () => {
  const s = await setup();
  const first = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });
  const second = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id });

  await assert.rejects(cancelOrder({ actor: s.other, orderId: first._id, reason: "x" }), notFound);
  await assert.rejects(cancelOrder({ actor: s.designer, orderId: first._id, reason: "x" }), notFound);
  await assert.rejects(cancelOrder({ actor: s.customer, orderId: "nope", reason: "x" }), notFound);

  assert.equal((await cancelOrder({ actor: s.secretary, orderId: first._id, reason: "Customer phoned" })).status, "Cancelled");
  assert.equal((await cancelOrder({ actor: s.admin, orderId: second._id, reason: "Duplicate" })).status, "Cancelled");
});

test("only a Requested order can be cancelled for now", async () => {
  const s = await setup();
  const inDesign = await makeSubmitted({ businessId: s.businessId, customerId: s.customer.id, status: "In Design" });
  const draft = await makeDraft({ businessId: s.businessId, customerId: s.customer.id });

  await assert.rejects(cancelOrder({ actor: s.customer, orderId: inDesign._id, reason: "x" }), {
    code: "INVALID_ORDER_TRANSITION",
    statusCode: 409,
  });
  await assert.rejects(cancelOrder({ actor: s.customer, orderId: draft._id, reason: "x" }), {
    code: "INVALID_ORDER_TRANSITION",
  });
});

test("a walk-in order: a customer cannot cancel it, a Secretary can", async () => {
  const s = await setup();
  const walkIn = await makeSubmitted({ businessId: s.businessId, changes: walkInChanges() });

  await assert.rejects(cancelOrder({ actor: s.customer, orderId: walkIn._id, reason: "x" }), notFound);
  assert.equal((await cancelOrder({ actor: s.secretary, orderId: walkIn._id, reason: "Customer left" })).status, "Cancelled");
});