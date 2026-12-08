import test, { before, after, mock } from "node:test";
import assert from "node:assert/strict";

import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import OrderNumberCounter from "../models/order-number-counter.model.js";
import File from "../../files/models/file.model.js";
import { ORDER_STATUSES as S } from "../order.constants.js";
import {
  applyOrderTransition,
  transitionOrder,
} from "../services/order-transition.service.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId, actorOf, makeSubmitted } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, OrderStatusHistory, OrderNumberCounter, File);
});
after(async () => {
  await dropTestDatabase();
});

const historyOf = (order) => OrderStatusHistory.find({ orderId: order._id }).lean();
const statusOf = async (order) => (await Order.findById(order._id).lean()).status;

test("a designer moves Requested to In Design, and the history row is written", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const designer = actorOf({ businessId, roles: ["designer"] });

  const result = await transitionOrder({ orderId: order._id, toStatus: S.IN_DESIGN, actor: designer });

  assert.equal(result.status, S.IN_DESIGN);
  assert.equal(await statusOf(order), "In Design");
  const rows = await historyOf(order);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fromStatus, "Requested");
  assert.equal(rows[0].toStatus, "In Design");
  assert.deepEqual(rows[0].actorRoles, ["designer"]);
  assert.equal(String(rows[0].actorId), String(designer.id));
});

test("a customer cannot do a staff-side change", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const customer = actorOf({ businessId, roles: ["customer"], id: order.customerId });

  await assert.rejects(
    transitionOrder({ orderId: order._id, toStatus: S.IN_DESIGN, actor: customer }),
    { code: "ORDER_TRANSITION_FORBIDDEN" }
  );
  assert.equal(await statusOf(order), "Requested");
  assert.equal((await historyOf(order)).length, 0);
});

test("cancelling needs a reason; Cancelled is a dead end", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const owner = actorOf({ businessId, roles: ["customer"], id: order.customerId });

  await assert.rejects(
    transitionOrder({ orderId: order._id, toStatus: S.CANCELLED, actor: owner, reason: "   " }),
    { code: "TRANSITION_REASON_REQUIRED" }
  );
  assert.equal(await statusOf(order), "Requested");

  await transitionOrder({
    orderId: order._id,
    toStatus: S.CANCELLED,
    actor: owner,
    reason: "I no longer need it.",
  });
  assert.equal(await statusOf(order), "Cancelled");
  assert.equal((await historyOf(order))[0].reason, "I no longer need it.");

  const admin = actorOf({ businessId, roles: ["admin"] });
  await assert.rejects(
    transitionOrder({ orderId: order._id, toStatus: S.REQUESTED, actor: admin }),
    { code: "INVALID_ORDER_TRANSITION" }
  );
});

test("another customer cannot cancel someone else's order", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const stranger = actorOf({ businessId, roles: ["customer"] });

  await assert.rejects(
    transitionOrder({ orderId: order._id, toStatus: S.CANCELLED, actor: stranger, reason: "x" }),
    { code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED" }
  );
  assert.equal(await statusOf(order), "Requested");
});

test("production can never be started here, not even by the Admin", async () => {
  const businessId = newId();
  for (const status of [S.PAYMENT_CONFIRMED, S.REWORK_REQUIRED]) {
    const order = await makeSubmitted({ businessId, status });
    for (const roles of [["admin"], ["operator"], ["admin", "operator"]]) {
      await assert.rejects(
        transitionOrder({
          orderId: order._id,
          toStatus: S.IN_PRODUCTION,
          actor: actorOf({ businessId, roles }),
          // Extra flags are ignored: the service does not accept them.
          proofApproved: true,
          paymentFullyConfirmed: true,
        }),
        { code: "PRODUCTION_GATE_REQUIRES_VERIFICATION" }
      );
    }
    assert.equal(await statusOf(order), status);
    assert.equal((await historyOf(order)).length, 0);
  }
});

test("these refusals happen before any database work", async () => {
  const businessId = newId();
  const order = { _id: newId(), businessId, customerId: newId(), status: S.REQUESTED };
  const admin = actorOf({ businessId, roles: ["admin"] });
  const fakeSession = {};

  // no transaction
  await assert.rejects(
    applyOrderTransition({ order, toStatus: S.IN_DESIGN, actor: admin }),
    { code: "TRANSACTION_REQUIRED" }
  );
  // another business
  await assert.rejects(
    applyOrderTransition({
      order,
      toStatus: S.IN_DESIGN,
      actor: actorOf({ businessId: newId(), roles: ["admin"] }),
      session: fakeSession,
    }),
    { code: "ORDER_BUSINESS_MISMATCH" }
  );
  // unknown status
  await assert.rejects(
    applyOrderTransition({ order, toStatus: "Flying", actor: admin, session: fakeSession }),
    { code: "INVALID_DESTINATION_STATUS" }
  );
  // same status
  await assert.rejects(
    applyOrderTransition({ order, toStatus: S.REQUESTED, actor: admin, session: fakeSession }),
    { code: "ORDER_ALREADY_IN_STATUS" }
  );
});

test("an order from another business, or a bad id, is 'not found'", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const outsider = actorOf({ businessId: newId(), roles: ["admin"] });

  await assert.rejects(
    transitionOrder({ orderId: order._id, toStatus: S.IN_DESIGN, actor: outsider }),
    { code: "ORDER_NOT_FOUND", statusCode: 404 }
  );
  await assert.rejects(
    transitionOrder({ orderId: "nope", toStatus: S.IN_DESIGN, actor: outsider }),
    { code: "ORDER_NOT_FOUND" }
  );
  assert.equal(await statusOf(order), "Requested");
});

test("moving to the status it already has is refused", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  await assert.rejects(
    transitionOrder({
      orderId: order._id,
      toStatus: S.REQUESTED,
      actor: actorOf({ businessId, roles: ["admin"] }),
    }),
    { code: "ORDER_ALREADY_IN_STATUS" }
  );
});

test("the Admin and staff cannot approve a proof for the customer", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId, status: S.PROOF_SENT });
  for (const roles of [["admin"], ["secretary"], ["designer"]]) {
    await assert.rejects(
      transitionOrder({
        orderId: order._id,
        toStatus: S.PROOF_APPROVED,
        actor: actorOf({ businessId, roles }),
      }),
      { code: "CUSTOMER_ACTION_REQUIRED" }
    );
  }
  assert.equal(await statusOf(order), "Proof Sent");
});

test("two simultaneous changes leave exactly one winner and one history row", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const designerA = actorOf({ businessId, roles: ["designer"] });
  const designerB = actorOf({ businessId, roles: ["designer"] });

  const results = await Promise.allSettled([
    transitionOrder({ orderId: order._id, toStatus: S.IN_DESIGN, actor: designerA }),
    transitionOrder({ orderId: order._id, toStatus: S.IN_DESIGN, actor: designerB }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  assert.equal(await statusOf(order), "In Design");
  assert.equal((await historyOf(order)).length, 1);
});

test("if the history row cannot be written, the status change is undone", async () => {
  const businessId = newId();
  const order = await makeSubmitted({ businessId });
  const designer = actorOf({ businessId, roles: ["designer"] });

  mock.method(OrderStatusHistory, "create", async () => {
    throw new Error("history write failed");
  });
  try {
    await assert.rejects(
      transitionOrder({ orderId: order._id, toStatus: S.IN_DESIGN, actor: designer }),
      /history write failed/
    );
  } finally {
    mock.restoreAll();
  }

  assert.equal(await statusOf(order), "Requested");
  assert.equal((await historyOf(order)).length, 0);
});