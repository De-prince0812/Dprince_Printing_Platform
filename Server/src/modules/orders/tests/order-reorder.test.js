import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Order from "../models/order.model.js";
import Service from "../../serviceCatalogue/models/service.model.js";
import File from "../../files/models/file.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import {
  createOrderDraft,
  deleteOrderDraft,
} from "../services/order-draft.service.js";
import { reorderOrder } from "../services/order-reorder.service.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId, insertUser, makeSubmitted, makeFile } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order, Service, File, AuditLog);
});
after(async () => {
  await dropTestDatabase();
});

const setup = async () => {
  const businessId = newId();
  const user = await insertUser({ businessId, roles: ["customer"], name: "Ada Obi" });
  return { businessId, actor: { ...user, phone: "08012345678", email: "ada@example.test" } };
};

const makeService = (businessId, changes = {}) =>
  Service.create({
    businessId,
    name: `Service ${newId()}`,
    slug: `svc-${newId()}`,
    category: "printing_branding",
    ...changes,
  });

const refused = (promise, code) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });

test("order again makes a new draft with the same details and no files", async () => {
  const { businessId, actor } = await setup();
  const file = await makeFile({ businessId, ownerId: actor.id });
  const source = await makeSubmitted({
    businessId,
    customerId: actor.id,
    changes: {
      status: "Completed",
      customerInstructions: "Call first",
      fulfillmentMethod: "delivery",
      deliveryAddress: { label: "Home", street: "1 Oke St", city: "Ibadan", state: "Oyo" },
      items: [
        {
          name: "Business cards",
          description: "Matte",
          quantity: 250,
          specifications: [{ key: "Paper", value: "350gsm" }],
          files: [file._id],
        },
      ],
    },
  });

  const draft = await reorderOrder({ actor, orderId: source._id });

  assert.equal(draft.status, "draft");
  assert.equal(draft.orderNumber, null);
  assert.notEqual(String(draft._id), String(source._id));
  assert.equal(String(draft.customerId), String(actor.id));
  assert.equal(draft.customerInstructions, "Call first");
  assert.equal(draft.fulfillmentMethod, "delivery");
  assert.equal(draft.deliveryAddress.street, "1 Oke St");
  assert.equal(draft.items[0].name, "Business cards");
  assert.equal(draft.items[0].quantity, 250);
  assert.equal(draft.items[0].specifications[0].value, "350gsm");
  assert.equal(draft.items[0].files.length, 0);
  assert.equal(draft.customerPhone, "08012345678");

  // The old order is untouched and keeps its file.
  const old = await Order.findById(source._id).lean();
  assert.equal(old.status, "Completed");
  assert.equal(String(old.items[0].files[0]), String(file._id));

  assert.equal(await AuditLog.countDocuments({ targetId: draft._id, action: AUDIT_ACTIONS.ORDER_REORDERED }), 1);
});

test("a service still active stays linked; an inactive one is unlinked", async () => {
  const { businessId, actor } = await setup();
  const live = await makeService(businessId, { name: "Flyers" });
  const retired = await makeService(businessId, { name: "Old Service", isActive: false });
  const source = await makeSubmitted({
    businessId,
    customerId: actor.id,
    changes: {
      items: [
        { name: "Flyers", quantity: 10, serviceId: live._id, serviceNameSnapshot: "Flyers" },
        { name: "Old thing", quantity: 5, serviceId: retired._id, serviceNameSnapshot: "Old Service" },
      ],
    },
  });

  const draft = await reorderOrder({ actor, orderId: source._id });
  assert.equal(String(draft.items[0].serviceId), String(live._id));
  assert.equal(draft.items[1].serviceId, null);
  assert.equal(draft.items[1].name, "Old thing");
});

test("only the owner can order again; everyone else gets 'not found'", async () => {
  const { businessId, actor } = await setup();
  const source = await makeSubmitted({ businessId, customerId: actor.id });
  const walkIn = await makeSubmitted({
    businessId,
    changes: { customerType: "walk_in", customerId: null, createdBy: newId() },
  });
  const stranger = await insertUser({ businessId, roles: ["customer"] });
  const outsider = await insertUser({ businessId: newId(), roles: ["customer"] });

  await refused(reorderOrder({ actor: stranger, orderId: source._id }), "ORDER_NOT_FOUND");
  await refused(reorderOrder({ actor: outsider, orderId: source._id }), "ORDER_NOT_FOUND");
  await refused(reorderOrder({ actor, orderId: walkIn._id }), "ORDER_NOT_FOUND");
  await refused(reorderOrder({ actor, orderId: "nope" }), "ORDER_NOT_FOUND");
  await refused(reorderOrder({ actor, orderId: newId() }), "ORDER_NOT_FOUND");
  assert.equal(await Order.countDocuments({ status: "draft", businessId }), 0);
});

test("a draft cannot be reordered, and staff cannot use it", async () => {
  const { businessId, actor } = await setup();
  const draft = await createOrderDraft({ actor, input: {} });
  await refused(reorderOrder({ actor, orderId: draft._id }), "ORDER_NOT_REORDERABLE");

  const source = await makeSubmitted({ businessId, customerId: actor.id });
  for (const roles of [["secretary"], ["admin"], ["designer"]]) {
    const staff = await insertUser({ businessId, roles });
    await refused(reorderOrder({ actor: staff, orderId: source._id }), "ORDER_DRAFT_FORBIDDEN");
  }
});

test("a customer can hold 6 drafts; the 7th is refused until one is deleted", async () => {
  const { businessId, actor } = await setup();
  for (let i = 0; i < 6; i += 1) await createOrderDraft({ actor, input: {} });
  await refused(createOrderDraft({ actor, input: {} }), "DRAFT_LIMIT_REACHED");

  const drafts = await Order.find({ customerId: actor.id, status: "draft" });
  assert.equal(drafts.length, 6);

  await deleteOrderDraft({ actor, orderId: drafts[0]._id });
  await createOrderDraft({ actor, input: {} }); // a slot was freed
  await refused(createOrderDraft({ actor, input: {} }), "DRAFT_LIMIT_REACHED");

  // Another customer has their own 6.
  const other = await insertUser({ businessId, roles: ["customer"] });
  await createOrderDraft({ actor: other, input: {} });
});

test("submitted orders do not count towards the 6", async () => {
  const { businessId, actor } = await setup();
  for (let i = 0; i < 3; i += 1) await makeSubmitted({ businessId, customerId: actor.id });
  for (let i = 0; i < 6; i += 1) await createOrderDraft({ actor, input: {} });
  assert.equal(await Order.countDocuments({ customerId: actor.id, status: "draft" }), 6);
});

test("order again respects the 6-draft limit", async () => {
  const { businessId, actor } = await setup();
  const source = await makeSubmitted({ businessId, customerId: actor.id });
  for (let i = 0; i < 6; i += 1) await createOrderDraft({ actor, input: {} });
  await refused(reorderOrder({ actor, orderId: source._id }), "DRAFT_LIMIT_REACHED");
});

test("10 simultaneous drafts: exactly 6 are created", async () => {
  const { actor } = await setup();
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => createOrderDraft({ actor, input: {} }))
  );

  const ok = results.filter((r) => r.status === "fulfilled");
  const failed = results.filter((r) => r.status === "rejected");
  assert.equal(ok.length, 6);
  assert.ok(failed.every((r) => r.reason.code === "DRAFT_LIMIT_REACHED"));
  assert.equal(await Order.countDocuments({ customerId: actor.id, status: "draft" }), 6);
});