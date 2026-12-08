import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import Service from "../../serviceCatalogue/models/service.model.js";
import User from "../../users/models/user.model.js";
import File from "../../files/models/file.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import {
  createOrderDraft,
  updateOrderDraft,
  deleteOrderDraft,
} from "../services/order-draft.service.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId, insertUser, makeSubmitted, makeFile } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, OrderStatusHistory, Service, File, AuditLog);
});
after(async () => {
  await dropTestDatabase();
});

// A business with one customer. The actor looks like req.user (has phone and email).
const setup = async () => {
  const businessId = newId();
  const user = await insertUser({ businessId, roles: ["customer"], name: "Ada Obi" });
  const actor = { ...user, phone: "08012345678", email: "ada@example.test" };
  return { businessId, actor };
};

const makeService = (businessId, changes = {}) =>
  Service.create({
    businessId,
    name: `Service ${newId()}`,
    slug: `svc-${newId()}`,
    category: "printing_branding",
    ...changes,
  });

const refused = (promise, code, field) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    if (field) assert.ok(error.details.some((d) => d.field === field), `expected a problem on ${field}`);
    return true;
  });

const stored = (order) => Order.findById(order._id).lean();
const auditCount = (order, action) => AuditLog.countDocuments({ targetId: order._id, action });

test("a customer creates a draft; contact details come from the profile", async () => {
  const { businessId, actor } = await setup();
  const draft = await createOrderDraft({ actor, input: {} });

  assert.equal(draft.status, "draft");
  assert.equal(draft.orderNumber, null);
  assert.equal(draft.customerType, "registered");
  assert.equal(String(draft.customerId), String(actor.id));
  assert.equal(String(draft.createdBy), String(actor.id));
  assert.equal(String(draft.businessId), String(businessId));
  assert.equal(draft.customerName, "Ada Obi");
  assert.equal(draft.customerPhone, "08012345678");
  assert.equal(draft.customerEmail, "ada@example.test");
  assert.equal(await auditCount(draft, AUDIT_ACTIONS.ORDER_DRAFT_CREATED), 1);
  assert.equal(await OrderStatusHistory.countDocuments({ orderId: draft._id }), 0);
});

test("fields a client must not control are ignored", async () => {
  const { businessId, actor } = await setup();
  const draft = await createOrderDraft({
    actor,
    input: {
      status: "Completed",
      orderNumber: "DPR-2026-000001",
      orderYear: 2026,
      orderSequence: 1,
      submittedAt: new Date(),
      customerId: String(newId()),
      createdBy: String(newId()),
      businessId: String(newId()),
      customerType: "walk_in",
    },
  });
  const saved = await stored(draft);
  assert.equal(saved.status, "draft");
  assert.equal(saved.orderNumber, null);
  assert.equal(String(saved.customerId), String(actor.id));
  assert.equal(String(saved.businessId), String(businessId));
  assert.equal(saved.customerType, "registered");
});

test("only customers can manage drafts", async () => {
  const businessId = newId();
  for (const roles of [["secretary"], ["admin"], ["designer"], ["rider"]]) {
    const actor = await insertUser({ businessId, roles });
    await refused(createOrderDraft({ actor, input: {} }), "ORDER_DRAFT_FORBIDDEN");
    await refused(updateOrderDraft({ actor, orderId: newId(), input: { customerName: "x" } }), "ORDER_DRAFT_FORBIDDEN");
    await refused(deleteOrderDraft({ actor, orderId: newId() }), "ORDER_DRAFT_FORBIDDEN");
  }
  assert.equal(await Order.countDocuments({ businessId }), 0);
});

test("an item linked to a service keeps a name snapshot", async () => {
  const { businessId, actor } = await setup();
  const service = await makeService(businessId, { name: "Business Cards" });

  const draft = await createOrderDraft({
    actor,
    input: { items: [{ serviceId: String(service._id), quantity: 100 }] },
  });
  assert.equal(draft.items[0].serviceNameSnapshot, "Business Cards");
  assert.equal(draft.items[0].name, "Business Cards"); // defaulted from the service

  await Service.updateOne({ _id: service._id }, { $set: { name: "Premium Cards" } });
  assert.equal((await stored(draft)).items[0].serviceNameSnapshot, "Business Cards");
});

test("an unknown, inactive or other-business service is refused", async () => {
  const { businessId, actor } = await setup();
  const inactive = await makeService(businessId, { isActive: false });
  const foreign = await makeService(newId());

  for (const serviceId of [String(newId()), String(inactive._id), String(foreign._id)]) {
    await refused(
      createOrderDraft({ actor, input: { items: [{ name: "A", quantity: 1, serviceId }] } }),
      "ORDER_DRAFT_INVALID",
      "items.0.serviceId"
    );
  }
  await refused(
    createOrderDraft({ actor, input: { items: [{ name: "A", quantity: 1, serviceId: "nope" }] } }),
    "ORDER_DRAFT_INVALID",
    "items.0.serviceId"
  );
  assert.equal(await Order.countDocuments({ businessId }), 0);
});

test("blank specification rows are dropped; half-filled or oversized ones are refused", async () => {
  const { actor } = await setup();

  const draft = await createOrderDraft({
    actor,
    input: {
      items: [{
        name: "A",
        quantity: 1,
        specifications: [{ key: "", value: "" }, { key: " Paper ", value: " matte " }],
      }],
    },
  });
  assert.deepEqual(
    draft.items[0].specifications.map((s) => ({ key: s.key, value: s.value })),
    [{ key: "Paper", value: "matte" }]
  );

  await refused(
    createOrderDraft({ actor, input: { items: [{ name: "A", quantity: 1, specifications: [{ key: "Paper", value: "" }] }] } }),
    "ORDER_DRAFT_INVALID",
    "items.0.specifications.0"
  );
  await refused(
    createOrderDraft({
      actor,
      input: { items: [{ name: "A", quantity: 1, specifications: Array.from({ length: 21 }, (_, i) => ({ key: `K${i}`, value: "v" })) }] },
    }),
    "ORDER_DRAFT_INVALID",
    "items.0.specifications"
  );
});

test("quantity and size limits are enforced", async () => {
  const { actor } = await setup();
  for (const quantity of [0, -1, 2.5, "10", 100001]) {
    await refused(
      createOrderDraft({ actor, input: { items: [{ name: "A", quantity }] } }),
      "ORDER_DRAFT_INVALID",
      "items.0.quantity"
    );
  }
  const draft = await createOrderDraft({ actor, input: { items: [{ name: "A" }] } }); // empty quantity is fine in a draft
  assert.equal(draft.items[0].quantity, null);

  await refused(
    createOrderDraft({ actor, input: { items: Array.from({ length: 21 }, () => ({ name: "A", quantity: 1 })) } }),
    "ORDER_DRAFT_INVALID",
    "items"
  );
  await refused(
    createOrderDraft({ actor, input: { customerInstructions: "x".repeat(1001) } }),
    "ORDER_DRAFT_INVALID",
    "customerInstructions"
  );
  await refused(createOrderDraft({ actor, input: "nope" }), "ORDER_DRAFT_BODY_INVALID");
});

test("a saved address becomes a snapshot, and only your own can be used", async () => {
  const { businessId, actor } = await setup();
  const addressId = newId();
  await User.collection.updateOne(
    { _id: actor.id },
    { $set: { savedAddresses: [{ _id: addressId, label: "Home", street: "1 Oke St", landmark: "", city: "Ibadan", state: "Oyo", isDefault: true }] } }
  );

  const draft = await createOrderDraft({
    actor,
    input: { fulfillmentMethod: "delivery", savedAddressId: String(addressId) },
  });
  assert.equal(draft.deliveryAddress.street, "1 Oke St");
  assert.equal(draft.deliveryAddress.city, "Ibadan");

  // Editing the saved address later does not change the order.
  await User.collection.updateOne({ _id: actor.id }, { $set: { "savedAddresses.0.street": "99 New Rd" } });
  assert.equal((await stored(draft)).deliveryAddress.street, "1 Oke St");

  // Someone else cannot use this address id.
  const other = await insertUser({ businessId, roles: ["customer"] });
  await refused(
    createOrderDraft({ actor: other, input: { fulfillmentMethod: "delivery", savedAddressId: String(addressId) } }),
    "ORDER_DRAFT_INVALID",
    "savedAddressId"
  );
});

test("a typed address is stored, and pickup never keeps one", async () => {
  const { actor } = await setup();
  const typed = { street: " 12 Ring Rd ", city: "Ibadan", state: "Oyo" };

  const draft = await createOrderDraft({ actor, input: { fulfillmentMethod: "delivery", deliveryAddress: typed } });
  assert.equal(draft.deliveryAddress.street, "12 Ring Rd");

  const pickup = await updateOrderDraft({ actor, orderId: draft._id, input: { fulfillmentMethod: "pickup" } });
  assert.equal(pickup.deliveryAddress, null);
  assert.equal((await stored(draft)).deliveryAddress, null);

  const direct = await createOrderDraft({ actor, input: { fulfillmentMethod: "pickup", deliveryAddress: typed } });
  assert.equal(direct.deliveryAddress, null);
});

test("only the customer's own, unattached uploads can be put on a draft", async () => {
  const { businessId, actor } = await setup();
  const own = await makeFile({ businessId, ownerId: actor.id });
  const strangers = await makeFile({ businessId, ownerId: newId() });
  const attached = await makeFile({ businessId, ownerId: actor.id, orderId: newId() });

  const draft = await createOrderDraft({ actor, input: { items: [{ name: "A", quantity: 1, files: [String(own._id)] }] } });
  assert.equal(String(draft.items[0].files[0]), String(own._id));

  for (const file of [strangers, attached]) {
    await refused(
      createOrderDraft({ actor, input: { items: [{ name: "A", quantity: 1, files: [String(file._id)] }] } }),
      "ORDER_DRAFT_INVALID",
      "files"
    );
  }
  await refused(
    createOrderDraft({ actor, input: { items: [{ name: "A", quantity: 1, files: ["nope"] }] } }),
    "ORDER_DRAFT_INVALID",
    "items.0.files"
  );
});

test("updating changes only what was sent, and is audited without the address text", async () => {
  const { actor } = await setup();
  const draft = await createOrderDraft({
    actor,
    input: { items: [{ name: "Flyers", quantity: 10 }], fulfillmentMethod: "pickup" },
  });

  const first = await updateOrderDraft({ actor, orderId: draft._id, input: { customerInstructions: "Call me" } });
  assert.equal(first.customerInstructions, "Call me");
  assert.equal(first.items.length, 1);
  assert.equal(first.fulfillmentMethod, "pickup");

  const second = await updateOrderDraft({
    actor,
    orderId: draft._id,
    input: { items: [{ name: "Banner", quantity: 2 }], fulfillmentMethod: "delivery", deliveryAddress: { street: "SECRET STREET", city: "Ibadan", state: "Oyo" } },
  });
  assert.equal(second.items[0].name, "Banner");

  const audits = await AuditLog.find({ targetId: draft._id, action: AUDIT_ACTIONS.ORDER_DRAFT_UPDATED }).lean();
  assert.equal(audits.length, 2);
  assert.ok(!JSON.stringify(audits).includes("SECRET STREET"));

  await refused(updateOrderDraft({ actor, orderId: draft._id, input: {} }), "EMPTY_DRAFT_UPDATE");
  await refused(updateOrderDraft({ actor, orderId: draft._id, input: { items: [{ name: "A", quantity: 0 }] } }), "ORDER_DRAFT_INVALID", "items.0.quantity");
});

test("someone else's draft, a bad id or a submitted order cannot be changed", async () => {
  const { businessId, actor } = await setup();
  const draft = await createOrderDraft({ actor, input: {} });
  const stranger = await insertUser({ businessId, roles: ["customer"] });
  const outsider = await insertUser({ businessId: newId(), roles: ["customer"] });

  for (const who of [stranger, outsider]) {
    await refused(updateOrderDraft({ actor: who, orderId: draft._id, input: { customerName: "Hacked" } }), "ORDER_NOT_FOUND");
  }
  await refused(updateOrderDraft({ actor, orderId: "nope", input: { customerName: "x" } }), "ORDER_NOT_FOUND");
  assert.equal((await stored(draft)).customerName, "Ada Obi");

  const submitted = await makeSubmitted({ businessId, customerId: actor.id });
  await refused(updateOrderDraft({ actor, orderId: submitted._id, input: { customerName: "x" } }), "ORDER_NOT_EDITABLE");
});

test("a draft can be deleted by its owner only; submitted orders never", async () => {
  const { businessId, actor } = await setup();
  const draft = await createOrderDraft({ actor, input: {} });
  const stranger = await insertUser({ businessId, roles: ["customer"] });

  await refused(deleteOrderDraft({ actor: stranger, orderId: draft._id }), "ORDER_NOT_FOUND");
  assert.ok(await Order.exists({ _id: draft._id }));

  await deleteOrderDraft({ actor, orderId: draft._id });
  assert.equal(await Order.exists({ _id: draft._id }), null);
  assert.equal(await auditCount(draft, AUDIT_ACTIONS.ORDER_DRAFT_DELETED), 1);

  await refused(deleteOrderDraft({ actor, orderId: draft._id }), "ORDER_NOT_FOUND");
  await refused(deleteOrderDraft({ actor, orderId: "nope" }), "ORDER_NOT_FOUND");

  const submitted = await makeSubmitted({ businessId, customerId: actor.id });
  await refused(deleteOrderDraft({ actor, orderId: submitted._id }), "ORDER_NOT_EDITABLE");
  assert.ok(await Order.exists({ _id: submitted._id }));
});