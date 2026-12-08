import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Order from "../models/order.model.js";
import {
  canViewOrder,
  canManageDraft,
  buildOrderListFilter,
} from "../order-access.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId, actorOf, makeDraft, makeSubmitted } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Order);
});
after(async () => {
  await dropTestDatabase();
});

// A business with two customers and five orders, plus one order in another business.
const setup = async () => {
  const businessId = newId();
  const customerA = newId();
  const customerB = newId();
  const aDraft = await makeDraft({ businessId, customerId: customerA });
  const aSubmitted = await makeSubmitted({ businessId, customerId: customerA });
  const bDraft = await makeDraft({ businessId, customerId: customerB });
  const bSubmitted = await makeSubmitted({ businessId, customerId: customerB });
  const walkIn = await makeSubmitted({
    businessId,
    changes: { customerType: "walk_in", customerId: null, createdBy: newId() },
  });
  const elsewhere = await makeSubmitted({ businessId: newId() });
  return { businessId, customerA, customerB, aDraft, aSubmitted, bDraft, bSubmitted, walkIn, elsewhere };
};

const idSet = (orders) => new Set(orders.map((o) => String(o._id)));
const listFor = async (actor, options) =>
  idSet(await Order.find(buildOrderListFilter(actor, options)).lean());
const expectSet = (actual, orders) => assert.deepEqual([...actual].sort(), [...idSet(orders)].sort());

test("the list filter and the single-order rule agree for every kind of person", async () => {
  const s = await setup();
  const all = await Order.find({
    _id: { $in: [s.aDraft, s.aSubmitted, s.bDraft, s.bSubmitted, s.walkIn, s.elsewhere].map((o) => o._id) },
  }).lean();

  const people = {
    "customer A": [actorOf({ businessId: s.businessId, roles: ["customer"], id: s.customerA })],
    "customer B": [actorOf({ businessId: s.businessId, roles: ["customer"], id: s.customerB })],
    "secretary": [actorOf({ businessId: s.businessId, roles: ["secretary"] })],
    "admin": [actorOf({ businessId: s.businessId, roles: ["admin"] })],
    "designer, nothing assigned": [actorOf({ businessId: s.businessId, roles: ["designer"] })],
    "designer, assigned": [
      actorOf({ businessId: s.businessId, roles: ["designer"] }),
      { assignedOrderIds: [s.bSubmitted._id, s.aDraft._id, s.elsewhere._id] },
    ],
    "operator, assigned": [
      actorOf({ businessId: s.businessId, roles: ["operator"] }),
      { assignedOrderIds: [s.aSubmitted._id] },
    ],
    "rider": [actorOf({ businessId: s.businessId, roles: ["rider"] })],
    "no roles": [actorOf({ businessId: s.businessId, roles: [] })],
    "secretary + customer A": [
      actorOf({ businessId: s.businessId, roles: ["secretary", "customer"], id: s.customerA }),
    ],
    "secretary from another business": [actorOf({ businessId: newId(), roles: ["secretary"] })],
  };

  for (const [label, [actor, options]] of Object.entries(people)) {
    const listed = await listFor(actor, options);
    const allowed = idSet(all.filter((order) => canViewOrder(order, actor, options)));
    assert.deepEqual([...listed].sort(), [...allowed].sort(), `list and access disagree for ${label}`);
  }
});

test("each kind of person sees exactly the right orders", async () => {
  const s = await setup();
  const b = s.businessId;

  expectSet(
    await listFor(actorOf({ businessId: b, roles: ["customer"], id: s.customerA })),
    [s.aDraft, s.aSubmitted]
  );
  expectSet(
    await listFor(actorOf({ businessId: b, roles: ["customer"], id: s.customerB })),
    [s.bDraft, s.bSubmitted]
  );
  // Secretary and Admin: all submitted orders (walk-ins too), no drafts.
  for (const role of ["secretary", "admin"]) {
    expectSet(await listFor(actorOf({ businessId: b, roles: [role] })), [s.aSubmitted, s.bSubmitted, s.walkIn]);
  }
  // A designer sees only assigned, submitted orders; an assigned DRAFT stays hidden.
  expectSet(
    await listFor(actorOf({ businessId: b, roles: ["designer"] }), {
      assignedOrderIds: [s.bSubmitted._id, s.aDraft._id],
    }),
    [s.bSubmitted]
  );
  for (const roles of [["designer"], ["operator"], ["rider"], []]) {
    expectSet(await listFor(actorOf({ businessId: b, roles })), []);
  }
  // Combined roles add up.
  expectSet(
    await listFor(actorOf({ businessId: b, roles: ["secretary", "customer"], id: s.customerA })),
    [s.aDraft, s.aSubmitted, s.bSubmitted, s.walkIn]
  );
  // Another business sees nothing, whatever the role.
  expectSet(await listFor(actorOf({ businessId: newId(), roles: ["admin"] })), []);
});

test("a customer never sees a walk-in order, and only the owner manages a draft", async () => {
  const s = await setup();
  const b = s.businessId;
  const ownerA = actorOf({ businessId: b, roles: ["customer"], id: s.customerA });
  const ownerB = actorOf({ businessId: b, roles: ["customer"], id: s.customerB });
  const secretary = actorOf({ businessId: b, roles: ["secretary"] });
  const admin = actorOf({ businessId: b, roles: ["admin"] });

  assert.equal(canViewOrder(s.walkIn, ownerA), false);
  assert.equal(canManageDraft(s.aDraft, ownerA), true);
  assert.equal(canManageDraft(s.aDraft, ownerB), false);
  assert.equal(canManageDraft(s.aDraft, secretary), false);
  assert.equal(canManageDraft(s.aDraft, admin), false);
  assert.equal(canManageDraft(s.aDraft, actorOf({ businessId: newId(), roles: ["customer"], id: s.customerA })), false);
  assert.equal(canManageDraft(s.walkIn, ownerA), false);
  assert.equal(canManageDraft(null, ownerA), false);
});

test("a broken actor sees nothing", async () => {
  const s = await setup();
  for (const actor of [null, {}, { id: "nope", roles: ["admin"], businessId: s.businessId }]) {
    assert.equal(canViewOrder(s.aSubmitted, actor), false);
    expectSet(await listFor(actor), []);
  }
});