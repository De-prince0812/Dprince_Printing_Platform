import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import OrderStatusHistory from "../models/order-status-history.model.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(OrderStatusHistory);
});
after(async () => {
  await dropTestDatabase();
});

const newId = () => new mongoose.Types.ObjectId();

const rowData = (changes = {}) => ({
  businessId: newId(),
  orderId: newId(),
  fromStatus: "draft",
  toStatus: "Requested",
  actorType: "user",
  actorId: newId(),
  actorRoles: ["customer"],
  reason: "",
  ...changes,
});

test("a history row can be added and read back", async () => {
  const row = await OrderStatusHistory.create(rowData({ fromStatus: null }));
  const stored = await OrderStatusHistory.findById(row._id).lean();
  assert.equal(stored.toStatus, "Requested");
  assert.equal(stored.fromStatus, null);
  assert.ok(stored.createdAt instanceof Date);
});

test("a history row needs a valid status and actor type", async () => {
  await assert.rejects(OrderStatusHistory.create(rowData({ toStatus: "Flying" })), { name: "ValidationError" });
  await assert.rejects(OrderStatusHistory.create(rowData({ toStatus: undefined })), { name: "ValidationError" });
  await assert.rejects(OrderStatusHistory.create(rowData({ actorType: "robot" })), { name: "ValidationError" });
});

test("history rows cannot be updated or replaced", async () => {
  const row = await OrderStatusHistory.create(rowData());
  const filter = { _id: row._id };

  await assert.rejects(OrderStatusHistory.updateOne(filter, { $set: { reason: "edited" } }), /append-only/);
  await assert.rejects(OrderStatusHistory.updateMany(filter, { $set: { reason: "edited" } }), /append-only/);
  await assert.rejects(OrderStatusHistory.findOneAndUpdate(filter, { $set: { reason: "edited" } }), /append-only/);
  await assert.rejects(OrderStatusHistory.replaceOne(filter, rowData()), /append-only/);
  await assert.rejects(OrderStatusHistory.findOneAndReplace(filter, rowData()), /append-only/);

  const loaded = await OrderStatusHistory.findById(row._id);
  loaded.reason = "edited";
  await assert.rejects(loaded.save(), /append-only/);
  await assert.rejects(loaded.updateOne({ $set: { reason: "edited" } }), /append-only/);

  const stored = await OrderStatusHistory.findById(row._id).lean();
  assert.equal(stored.reason, "");
});

test("history rows cannot be deleted", async () => {
  const row = await OrderStatusHistory.create(rowData());
  const filter = { _id: row._id };

  await assert.rejects(OrderStatusHistory.deleteOne(filter), /append-only/);
  await assert.rejects(OrderStatusHistory.deleteMany(filter), /append-only/);
  await assert.rejects(OrderStatusHistory.findOneAndDelete(filter), /append-only/);

  const loaded = await OrderStatusHistory.findById(row._id);
  await assert.rejects(loaded.deleteOne(), /append-only/);

  assert.ok(await OrderStatusHistory.exists(filter));
});

test("adding many rows at once still works", async () => {
  const orderId = newId();
  await OrderStatusHistory.insertMany([
    rowData({ orderId, toStatus: "Requested" }),
    rowData({ orderId, fromStatus: "Requested", toStatus: "In Design" }),
  ]);
  assert.equal(await OrderStatusHistory.countDocuments({ orderId }), 2);
});