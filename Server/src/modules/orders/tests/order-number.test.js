import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import OrderNumberCounter from "../models/order-number-counter.model.js";
import { generateOrderNumber, getBusinessYear } from "../services/order-number.service.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(OrderNumberCounter);
});
after(async () => {
  await dropTestDatabase();
});

const newId = () => new mongoose.Types.ObjectId();
const june = new Date("2026-06-15T12:00:00Z");

test("numbers for one business and year run 1, 2, 3 in the agreed format", async () => {
  const businessId = newId();
  const first = await generateOrderNumber({ businessId, date: june });
  const second = await generateOrderNumber({ businessId, date: june });
  const third = await generateOrderNumber({ businessId, date: june });

  assert.deepEqual(first, { orderNumber: "DPR-2026-000001", orderYear: 2026, orderSequence: 1 });
  assert.equal(second.orderNumber, "DPR-2026-000002");
  assert.equal(third.orderSequence, 3);
});

test("50 simultaneous requests all get different numbers", async () => {
  const businessId = newId();
  const results = await Promise.all(
    Array.from({ length: 50 }, () => generateOrderNumber({ businessId, date: june }))
  );

  const sequences = results.map((r) => r.orderSequence).sort((a, b) => a - b);
  assert.deepEqual(sequences, Array.from({ length: 50 }, (_, i) => i + 1));
  assert.equal(new Set(results.map((r) => r.orderNumber)).size, 50);
  assert.equal(await OrderNumberCounter.countDocuments({ businessId }), 1);
});

test("the year follows Lagos time, not UTC", async () => {
  const businessId = newId();
  // 22:30 UTC on 31 Dec is 23:30 in Lagos: still 2026.
  const before = await generateOrderNumber({ businessId, date: new Date("2026-12-31T22:30:00Z") });
  // 23:30 UTC on 31 Dec is 00:30 on 1 Jan in Lagos: already 2027.
  const after = await generateOrderNumber({ businessId, date: new Date("2026-12-31T23:30:00Z") });

  assert.equal(before.orderNumber, "DPR-2026-000001");
  assert.equal(after.orderNumber, "DPR-2027-000001"); // a new year starts again at 1
  assert.equal(getBusinessYear(new Date("2026-12-31T23:30:00Z")), 2027);
});

test("each business has its own counter", async () => {
  const a = await generateOrderNumber({ businessId: newId(), date: june });
  const b = await generateOrderNumber({ businessId: newId(), date: june });
  assert.equal(a.orderSequence, 1);
  assert.equal(b.orderSequence, 1);
});

test("a missing or invalid business id is refused", async () => {
  await assert.rejects(generateOrderNumber({ businessId: undefined }), TypeError);
  await assert.rejects(generateOrderNumber({ businessId: "nope" }), TypeError);
  await assert.rejects(generateOrderNumber(), TypeError);
});

test("an invalid date is refused", () => {
  assert.throws(() => getBusinessYear(new Date("garbage")), TypeError);
  assert.throws(() => getBusinessYear("2026-01-01"), TypeError);
});