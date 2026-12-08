import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import { ORDER_LIMITS } from "../order.constants.js";
import { formatOrderNumber } from "../order-number-format.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, OrderStatusHistory);
});
after(async () => {
  await dropTestDatabase();
});

const newId = () => new mongoose.Types.ObjectId();
const businessId = newId();

// A valid registered-customer DRAFT. Each test changes one thing.
const draftData = (changes = {}) => {
  const customerId = newId();
  return {
    businessId,
    customerId,
    createdBy: customerId,
    customerType: "registered",
    customerName: "Ada Obi",
    customerPhone: "08012345678",
    items: [{ name: "Business cards", quantity: 100 }],
    fulfillmentMethod: "pickup",
    ...changes,
  };
};

// A valid SUBMITTED order (has its number and the Requested status).
let nextSequence = 0;
const submittedData = (changes = {}) => {
  nextSequence += 1;
  return {
    ...draftData(),
    status: "Requested",
    orderYear: 2026,
    orderSequence: nextSequence,
    orderNumber: formatOrderNumber(2026, nextSequence),
    submittedAt: new Date(),
    ...changes,
  };
};

const walkInData = (changes = {}) =>
  submittedData({
    customerType: "walk_in",
    customerId: null,
    createdBy: newId(), // the staff member who recorded it
    customerName: "Mr Bello",
    ...changes,
  });

const validationFails = (data) => assert.rejects(Order.create(data), { name: "ValidationError" });

// -------------------- consistency rules --------------------

test("a valid draft saves, with no order number", async () => {
  const order = await Order.create(draftData());
  assert.equal(order.status, "draft");
  assert.equal(order.orderNumber, null);
  assert.equal(order.submittedAt, null);
});

test("a draft cannot carry any part of an order number", async () => {
  await validationFails(draftData({ orderNumber: "DPR-2026-000001" }));
  await validationFails(draftData({ orderSequence: 1 }));
  await validationFails(draftData({ submittedAt: new Date() }));
});

test("a walk-in order can never be a draft", async () => {
  await validationFails(draftData({ customerType: "walk_in", customerId: null }));
});

test("a draft must be created by its own customer", async () => {
  await validationFails(draftData({ createdBy: newId() }));
});

test("a submitted order needs all four number parts", async () => {
  await validationFails(submittedData({ orderNumber: null }));
  await validationFails(submittedData({ orderYear: null }));
  await validationFails(submittedData({ orderSequence: null }));
  await validationFails(submittedData({ submittedAt: null }));
});

test("the order number must match its year and sequence", async () => {
  await validationFails(submittedData({ orderNumber: "DPR-2026-999999" }));
});

test("a walk-in order is recorded complete, by a staff member", async () => {
  const order = await Order.create(walkInData());
  assert.equal(order.customerType, "walk_in");
  assert.equal(order.customerId, null);
  assert.equal(order.status, "Requested");
});

test("registered and walk-in orders must be consistent about the account", async () => {
  await validationFails(walkInData({ customerId: newId() }));
  await validationFails(submittedData({ customerId: null }));
});

// -------------------- shape and limits --------------------

test("specifications must be text key/value pairs, not free-form objects", async () => {
  await validationFails(
    draftData({ items: [{ name: "A", quantity: 1, specifications: { Paper: "matte" } }] })
  );
  const good = await Order.create(
    draftData({
      items: [{ name: "A", quantity: 1, specifications: [{ key: "Paper", value: "matte" }] }],
    })
  );
  assert.equal(good.items[0].specifications[0].key, "Paper");
});

test("the size limits are enforced", async () => {
  const item = { name: "A", quantity: 1 };

  await validationFails(draftData({ items: Array.from({ length: ORDER_LIMITS.MAX_ITEMS + 1 }, () => item) }));
  await validationFails(
    draftData({ items: [{ ...item, files: Array.from({ length: ORDER_LIMITS.MAX_FILES_PER_ITEM + 1 }, newId) }] })
  );
  await validationFails(
    draftData({
      items: [
        {
          ...item,
          specifications: Array.from({ length: ORDER_LIMITS.MAX_SPECIFICATIONS + 1 }, (_, i) => ({
            key: `K${i}`,
            value: "v",
          })),
        },
      ],
    })
  );
  await validationFails(draftData({ items: [{ ...item, quantity: ORDER_LIMITS.MAX_QUANTITY + 1 }] }));
  await validationFails(draftData({ customerInstructions: "x".repeat(ORDER_LIMITS.INSTRUCTIONS_MAX + 1) }));
  await validationFails(
    draftData({
      items: [{ ...item, specifications: [{ key: "k".repeat(ORDER_LIMITS.SPEC_KEY_MAX + 1), value: "v" }] }],
    })
  );
});

// -------------------- order number protection --------------------

test("a draft can receive its number and the Requested status in one save", async () => {
  const draft = await Order.create(draftData());
  draft.orderYear = 2026;
  draft.orderSequence = 900001;
  draft.orderNumber = formatOrderNumber(2026, 900001);
  draft.submittedAt = new Date();
  draft.status = "Requested";
  await draft.save();

  const stored = await Order.findById(draft._id).lean();
  assert.equal(stored.orderNumber, "DPR-2026-900001");
  assert.equal(stored.status, "Requested");
});

test("number details cannot be changed or removed by saving after submission", async () => {
  const created = await Order.create(submittedData());

  const changeDate = await Order.findById(created._id);
  changeDate.submittedAt = new Date("2020-01-01T00:00:00Z");
  await assert.rejects(changeDate.save(), /cannot be changed or removed/);

  const changeNumber = await Order.findById(created._id);
  changeNumber.orderNumber = "DPR-2026-123456";
  await assert.rejects(changeNumber.save());

  const clear = await Order.findById(created._id);
  clear.orderNumber = null;
  await assert.rejects(clear.save());

  const stored = await Order.findById(created._id).lean();
  assert.equal(stored.orderNumber, created.orderNumber);
  assert.equal(stored.submittedAt.getTime(), created.submittedAt.getTime());
});

test("direct queries cannot change protected fields", async () => {
  const created = await Order.create(submittedData());
  const attempts = [
    { $set: { orderNumber: "DPR-2026-999999" } },
    { orderNumber: "DPR-2026-999999" },
    { $unset: { submittedAt: "" } },
    { $set: { orderYear: 1999 } },
    { $set: { status: "Completed" } },
    { $set: { businessId: newId() } },
    { $set: { createdBy: newId() } },
    { $set: { customerType: "walk_in" } },
    { $set: { customerId: newId() } },
    { $rename: { customerName: "orderNumber" } },
    { $rename: { orderNumber: "customerName" } },
  ];

  for (const update of attempts) {
    await assert.rejects(
      Order.updateOne({ _id: created._id }, update),
      /cannot be changed directly/,
      `updateOne should refuse ${JSON.stringify(update)}`
    );
  }
  
    // Mongoose refuses pipeline updates by itself unless this option is on...
  assert.throws(
    () => Order.updateOne({ _id: created._id }, [{ $set: { orderSequence: 5 } }]),
    /updatePipeline/
  );
  // ...and if the option IS on, our own guard still refuses.
  await assert.rejects(
    Order.updateOne({ _id: created._id }, [{ $set: { orderSequence: 5 } }], { updatePipeline: true }),
    /cannot be changed directly/
  );

  await assert.rejects(
    Order.updateMany({ _id: created._id }, { $set: { status: "Cancelled" } }),
    /cannot be changed directly/
  );
  await assert.rejects(
    Order.findOneAndUpdate({ _id: created._id }, { $set: { status: "Cancelled" } }),
    /cannot be changed directly/
  );

  const stored = await Order.findById(created._id).lean();
  assert.equal(stored.orderNumber, created.orderNumber);
  assert.equal(stored.status, "Requested");
});

test("direct queries may still change ordinary fields", async () => {
  const created = await Order.create(submittedData());
  await Order.updateOne({ _id: created._id }, { $set: { customerName: "Changed Name" } });
  const stored = await Order.findById(created._id).lean();
  assert.equal(stored.customerName, "Changed Name");
});

test("replacing an order and bulk or find-and-delete are refused", async () => {
  const created = await Order.create(submittedData());
  await assert.rejects(Order.replaceOne({ _id: created._id }, draftData()), /not permitted/);
  await assert.rejects(Order.findOneAndReplace({ _id: created._id }, draftData()), /not permitted/);
  await assert.rejects(Order.deleteMany({ _id: created._id }), /not permitted/);
  await assert.rejects(Order.findOneAndDelete({ _id: created._id }), /not permitted/);
  assert.ok(await Order.exists({ _id: created._id }));
});

// -------------------- deleting --------------------

test("a draft can be deleted, a submitted order cannot (query form)", async () => {
  const draft = await Order.create(draftData());
  const submitted = await Order.create(submittedData());

  const gone = await Order.deleteOne({ _id: draft._id });
  assert.equal(gone.deletedCount, 1);

  const refused = await Order.deleteOne({ _id: submitted._id });
  assert.equal(refused.deletedCount, 0);
  assert.ok(await Order.exists({ _id: submitted._id }));

  // Asking explicitly for the submitted status does not get around it.
  const trick = await Order.deleteOne({ _id: submitted._id, status: "Requested" });
  assert.equal(trick.deletedCount, 0);
  assert.ok(await Order.exists({ _id: submitted._id }));
});

test("a loaded submitted order refuses to delete itself (document form)", async () => {
  const created = await Order.create(submittedData());
  const loaded = await Order.findById(created._id);
  await assert.rejects(loaded.deleteOne(), /Only a draft order can be deleted/);
  assert.ok(await Order.exists({ _id: created._id }));

  const draft = await Order.create(draftData());
  const loadedDraft = await Order.findById(draft._id);
  await loadedDraft.deleteOne();
  assert.equal(await Order.exists({ _id: draft._id }), null);
});

// -------------------- indexes and concurrency --------------------

test("two orders cannot share an order number in one business", async () => {
  const first = submittedData();
  await Order.create(first);
  await assert.rejects(
    Order.create({ ...submittedData(), orderNumber: first.orderNumber, orderSequence: first.orderSequence }),
    (error) => error?.code === 11000
  );
});

test("saving a stale copy of an order is refused", async () => {
  const created = await Order.create(draftData());
  const copyOne = await Order.findById(created._id);
  const copyTwo = await Order.findById(created._id);

  copyOne.customerName = "First change";
  await copyOne.save();

  copyTwo.customerName = "Second change";
  await assert.rejects(copyTwo.save(), { name: "VersionError" });
});