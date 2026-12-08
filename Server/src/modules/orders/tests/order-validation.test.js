import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { ORDER_LIMITS } from "../order.constants.js";
import { getSubmissionProblems } from "../order-validation.js";

const makeId = () => randomBytes(12).toString("hex");

// A complete, valid registered order. Each test changes one thing.
const validOrder = (changes = {}) => ({
  customerType: "registered",
  customerId: makeId(),
  customerName: "Ada Obi",
  customerPhone: "08012345678",
  items: [
    {
      name: "Business cards",
      quantity: 500,
      files: [makeId()],
      specifications: [{ key: "Paper", value: "350gsm matte" }],
    },
  ],
  fulfillmentMethod: "pickup",
  deliveryAddress: null,
  ...changes,
});

const validWalkIn = (changes = {}) =>
  validOrder({
    customerType: "walk_in",
    customerId: null,
    items: [{ name: "Banner", quantity: 1, files: [], specifications: [] }],
    ...changes,
  });

// Which fields were reported?
const fieldsOf = (order) => getSubmissionProblems(order).map((p) => p.field);

test("a complete registered order has no problems", () => {
  assert.deepEqual(getSubmissionProblems(validOrder()), []);
});

test("a complete walk-in order has no problems", () => {
  assert.deepEqual(getSubmissionProblems(validWalkIn()), []);
});

test("a missing order is reported, not thrown", () => {
  assert.deepEqual(fieldsOf(null), ["order"]);
});

test("name and phone are required", () => {
  const fields = fieldsOf(validOrder({ customerName: "  ", customerPhone: "" }));
  assert.ok(fields.includes("customerName"));
  assert.ok(fields.includes("customerPhone"));
});

test("a registered order needs a customer account", () => {
  assert.ok(fieldsOf(validOrder({ customerId: null })).includes("customerId"));
});

test("a walk-in order must not have a customer account", () => {
  assert.ok(fieldsOf(validWalkIn({ customerId: makeId() })).includes("customerId"));
});

test("an unknown customer type is reported", () => {
  assert.ok(fieldsOf(validOrder({ customerType: "visitor" })).includes("customerType"));
});

test("at least one item is required", () => {
  assert.ok(fieldsOf(validOrder({ items: [] })).includes("items"));
});

test("too many items are reported", () => {
  const items = Array.from({ length: ORDER_LIMITS.MAX_ITEMS + 1 }, () => ({
    name: "Flyer",
    quantity: 10,
  }));
  assert.ok(fieldsOf(validOrder({ items })).includes("items"));
});

test("an item needs a name", () => {
  const items = [{ name: " ", quantity: 5 }];
  assert.ok(fieldsOf(validOrder({ items })).includes("items.0.name"));
});

test("quantity must be a whole number within the limits", () => {
  const bad = [0, -3, 2.5, "10", null, undefined, ORDER_LIMITS.MAX_QUANTITY + 1];
  for (const quantity of bad) {
    const items = [{ name: "Flyer", quantity }];
    assert.ok(
      fieldsOf(validOrder({ items })).includes("items.0.quantity"),
      `quantity ${String(quantity)} should be refused`
    );
  }
  for (const quantity of [1, ORDER_LIMITS.MAX_QUANTITY]) {
    const items = [{ name: "Flyer", quantity }];
    assert.equal(fieldsOf(validOrder({ items })).includes("items.0.quantity"), false);
  }
});

test("too many files on one item are reported", () => {
  const files = Array.from({ length: ORDER_LIMITS.MAX_FILES_PER_ITEM + 1 }, makeId);
  const items = [{ name: "Flyer", quantity: 5, files }];
  assert.ok(fieldsOf(validOrder({ items })).includes("items.0.files"));
});

test("files cannot be attached to a walk-in order", () => {
  const items = [{ name: "Flyer", quantity: 5, files: [makeId()] }];
  assert.ok(fieldsOf(validWalkIn({ items })).includes("items.0.files"));
});

test("specifications are checked for count and length", () => {
  const tooMany = Array.from({ length: ORDER_LIMITS.MAX_SPECIFICATIONS + 1 }, (_, i) => ({
    key: `K${i}`,
    value: "v",
  }));
  assert.ok(
    fieldsOf(validOrder({ items: [{ name: "A", quantity: 1, specifications: tooMany }] }))
      .includes("items.0.specifications")
  );

  const badSpecs = [
    { key: "", value: "x" },
    { key: "k".repeat(ORDER_LIMITS.SPEC_KEY_MAX + 1), value: "x" },
    { key: "Size", value: "" },
    { key: "Size", value: "v".repeat(ORDER_LIMITS.SPEC_VALUE_MAX + 1) },
  ];
  const fields = fieldsOf(
    validOrder({ items: [{ name: "A", quantity: 1, specifications: badSpecs }] })
  );
  assert.ok(fields.includes("items.0.specifications.0.key"));
  assert.ok(fields.includes("items.0.specifications.1.key"));
  assert.ok(fields.includes("items.0.specifications.2.value"));
  assert.ok(fields.includes("items.0.specifications.3.value"));
});

test("pickup or delivery must be chosen", () => {
  assert.ok(fieldsOf(validOrder({ fulfillmentMethod: null })).includes("fulfillmentMethod"));
  assert.ok(fieldsOf(validOrder({ fulfillmentMethod: "courier" })).includes("fulfillmentMethod"));
});

test("delivery needs a street, city and state", () => {
  const full = { street: "12 Ring Rd", city: "Ibadan", state: "Oyo" };
  assert.deepEqual(
    getSubmissionProblems(validOrder({ fulfillmentMethod: "delivery", deliveryAddress: full })),
    []
  );

  for (const missing of ["street", "city", "state"]) {
    const address = { ...full, [missing]: " " };
    assert.ok(
      fieldsOf(validOrder({ fulfillmentMethod: "delivery", deliveryAddress: address }))
        .includes("deliveryAddress"),
      `missing ${missing} should be reported`
    );
  }
  assert.ok(
    fieldsOf(validOrder({ fulfillmentMethod: "delivery", deliveryAddress: null }))
      .includes("deliveryAddress")
  );
});

test("a pickup order must not carry a delivery address", () => {
  const address = { street: "12 Ring Rd", city: "Ibadan", state: "Oyo" };
  assert.ok(
    fieldsOf(validOrder({ fulfillmentMethod: "pickup", deliveryAddress: address }))
      .includes("deliveryAddress")
  );
});

test("all problems are reported together", () => {
  const fields = fieldsOf({ customerType: "registered", items: [] });
  for (const expected of ["customerName", "customerPhone", "customerId", "items", "fulfillmentMethod"]) {
    assert.ok(fields.includes(expected), `${expected} should be reported`);
  }
});

test("checking an order never changes it", () => {
  const order = validOrder({ customerName: "" });
  const before = JSON.stringify(order);
  getSubmissionProblems(order);
  assert.equal(JSON.stringify(order), before);
});