import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import {
  ORDER_STATUSES as S,
  ORDER_STATUS_VALUES,
  ORDER_STAFF_ROLES,
  ORDER_LIMITS,
} from "../order.constants.js";
import {
  ORDER_TRANSITIONS,
  REASON_REQUIRED_STATUSES,
  PRODUCTION_GATED_STATUSES,
  getAllowedRoles,
  isCustomerOnlyTransition,
  isProductionGatedStatus,
} from "../order-transitions.js";
import {
  looksLikeObjectId,
  normalizeRoles,
  idsMatch,
  assertActorAndBusiness,
  assertActorCanTransition,
} from "../order-permissions.js";
import {
  OrderTransitionError,
  OrderSubmissionError,
  OrderRuleError,
} from "../order.errors.js";

// Make a fake id: 24 hex characters, like a real ObjectId.
const makeId = () => randomBytes(12).toString("hex");

const businessId = makeId();
const ownerId = makeId();
const otherCustomerId = makeId();

const ALL_ROLES = ["customer", ...ORDER_STAFF_ROLES];

// ---------------------------------------------------------------
// The workflow table
// ---------------------------------------------------------------

test("every status and role in the table is a known one", () => {
  for (const [from, targets] of Object.entries(ORDER_TRANSITIONS)) {
    assert.ok(ORDER_STATUS_VALUES.includes(from), `unknown status: ${from}`);
    for (const [to, roles] of Object.entries(targets)) {
      assert.ok(ORDER_STATUS_VALUES.includes(to), `unknown status: ${to}`);
      assert.ok(roles.length > 0, `${from} -> ${to} lists no roles`);
      for (const role of roles) {
        assert.ok(ALL_ROLES.includes(role), `unknown role: ${role}`);
      }
    }
  }
});

test("every status in the reason list is a known status", () => {
  for (const status of REASON_REQUIRED_STATUSES) {
    assert.ok(ORDER_STATUS_VALUES.includes(status));
  }
});

test("Requested can move to Cancelled, and a reason is required", () => {
  assert.deepEqual(getAllowedRoles(S.REQUESTED, S.CANCELLED), [
    "customer",
    "secretary",
    "admin",
  ]);
  assert.ok(REASON_REQUIRED_STATUSES.includes(S.CANCELLED));
});

test("In Production is a production-gated status", () => {
  assert.deepEqual([...PRODUCTION_GATED_STATUSES], [S.IN_PRODUCTION]);
  assert.equal(isProductionGatedStatus(S.IN_PRODUCTION), true);
  assert.equal(isProductionGatedStatus(S.QUALITY_CHECK), false);
});

test("statuses with no row have no way out (safe by default)", () => {
  const deadEnds = [
    S.COMPLETED,
    S.CLOSED,
    S.CANCELLED,
    S.EXPIRED,
    S.REFUNDED,
    S.ADMIN_REVIEW_REQUIRED,
  ];
  for (const status of deadEnds) {
    assert.equal(ORDER_TRANSITIONS[status], undefined, `${status} has a row`);
    assert.equal(getAllowedRoles(status, S.REQUESTED), null);
  }
});

test("customer-only detection", () => {
  assert.equal(isCustomerOnlyTransition(S.PROOF_SENT, S.PROOF_APPROVED), true);
  assert.equal(isCustomerOnlyTransition(S.DRAFT, S.REQUESTED), false);
  assert.equal(isCustomerOnlyTransition(S.REQUESTED, S.IN_DESIGN), false);
});

test("order limits are the agreed numbers", () => {
  assert.deepEqual(
    { ...ORDER_LIMITS },
    {
      MAX_ITEMS: 20,
      MAX_FILES_PER_ITEM: 10,
      MAX_SPECIFICATIONS: 20,
      MAX_QUANTITY: 100000,
      SPEC_KEY_MAX: 60,
      SPEC_VALUE_MAX: 300,
      INSTRUCTIONS_MAX: 1000,
    }
  );
});

// ---------------------------------------------------------------
// The permission matrix: every table row x every role x owner or not.
// The expected answer is written out separately from the real code.
// ---------------------------------------------------------------

const expectedAllowed = (allowedRoles, role, ownsOrder) => {
  if (role === "customer") {
    return allowedRoles.includes("customer") && ownsOrder;
  }
  return allowedRoles.includes(role);
};

for (const [from, targets] of Object.entries(ORDER_TRANSITIONS)) {
  for (const [to, allowedRoles] of Object.entries(targets)) {
    test(`permission matrix: ${from} -> ${to}`, () => {
      const order = { businessId, customerId: ownerId };

      for (const role of ALL_ROLES) {
        for (const ownsOrder of [true, false]) {
          const actor = {
            id: ownsOrder ? ownerId : otherCustomerId,
            roles: [role],
            businessId,
          };
          const label = `${role} (owner: ${ownsOrder})`;

          if (expectedAllowed(allowedRoles, role, ownsOrder)) {
            assert.doesNotThrow(
              () => assertActorCanTransition(order, actor, allowedRoles),
              `${label} should be allowed`
            );
          } else {
            assert.throws(
              () => assertActorCanTransition(order, actor, allowedRoles),
              (error) => error instanceof OrderTransitionError,
              `${label} should be refused`
            );
          }
        }
      }
    });
  }
}

// ---------------------------------------------------------------
// Specific cases (including the bug found in the review)
// ---------------------------------------------------------------

const order = { businessId, customerId: ownerId };
const walkInOrder = { businessId, customerId: null };

const submitRoles = getAllowedRoles(S.DRAFT, S.REQUESTED);
const proofRoles = getAllowedRoles(S.PROOF_SENT, S.PROOF_APPROVED);

test("a Secretary can submit a draft (finding 7 regression)", () => {
  const actor = { id: makeId(), roles: ["secretary"], businessId };
  assert.doesNotThrow(() => assertActorCanTransition(order, actor, submitRoles));
});

test("the Admin can submit a draft (finding 7 regression)", () => {
  const actor = { id: makeId(), roles: ["admin"], businessId };
  assert.doesNotThrow(() => assertActorCanTransition(order, actor, submitRoles));
});

test("the owning customer can submit their own draft", () => {
  const actor = { id: ownerId, roles: ["customer"], businessId };
  assert.doesNotThrow(() => assertActorCanTransition(order, actor, submitRoles));
});

test("another customer cannot submit it", () => {
  const actor = { id: otherCustomerId, roles: ["customer"], businessId };
  assert.throws(() => assertActorCanTransition(order, actor, submitRoles), {
    code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED",
  });
});

test("a designer cannot submit a draft", () => {
  const actor = { id: makeId(), roles: ["designer"], businessId };
  assert.throws(() => assertActorCanTransition(order, actor, submitRoles), {
    code: "ORDER_TRANSITION_FORBIDDEN",
  });
});

test("the Admin cannot approve a proof for the customer", () => {
  const actor = { id: makeId(), roles: ["admin"], businessId };
  assert.throws(() => assertActorCanTransition(order, actor, proofRoles), {
    code: "CUSTOMER_ACTION_REQUIRED",
  });
});

test("a Secretary cannot approve a proof for the customer", () => {
  const actor = { id: makeId(), roles: ["secretary"], businessId };
  assert.throws(() => assertActorCanTransition(order, actor, proofRoles), {
    code: "CUSTOMER_ACTION_REQUIRED",
  });
});

test("only the owning customer can approve their proof", () => {
  const owner = { id: ownerId, roles: ["customer"], businessId };
  const other = { id: otherCustomerId, roles: ["customer"], businessId };
  assert.doesNotThrow(() => assertActorCanTransition(order, owner, proofRoles));
  assert.throws(() => assertActorCanTransition(order, other, proofRoles), {
    code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED",
  });
});

test("a walk-in order has no customer owner, so no customer can act on it", () => {
  const actor = { id: ownerId, roles: ["customer"], businessId };
  assert.throws(
    () => assertActorCanTransition(walkInOrder, actor, proofRoles),
    { code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED" }
  );
});

test("a Secretary can submit a walk-in draft", () => {
  const actor = { id: makeId(), roles: ["secretary"], businessId };
  assert.doesNotThrow(() =>
    assertActorCanTransition(walkInOrder, actor, submitRoles)
  );
});

test("a person with several roles gets the combined rights", () => {
  // Designer who is also the owning customer may approve the proof.
  const owner = { id: ownerId, roles: ["designer", "customer"], businessId };
  assert.doesNotThrow(() => assertActorCanTransition(order, owner, proofRoles));

  // Designer who is a customer but NOT the owner may not.
  const other = {
    id: otherCustomerId,
    roles: ["designer", "customer"],
    businessId,
  };
  assert.throws(() => assertActorCanTransition(order, other, proofRoles), {
    code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED",
  });

  // Admin who is also the owning customer may approve their own proof.
  const adminOwner = { id: ownerId, roles: ["admin", "customer"], businessId };
  assert.doesNotThrow(() =>
    assertActorCanTransition(order, adminOwner, proofRoles)
  );
});

test("an empty or missing list of allowed roles refuses everyone", () => {
  const actor = { id: makeId(), roles: ["admin"], businessId };
  assert.throws(() => assertActorCanTransition(order, actor, []), {
    code: "ORDER_TRANSITION_FORBIDDEN",
  });
  assert.throws(() => assertActorCanTransition(order, actor, null), {
    code: "ORDER_TRANSITION_FORBIDDEN",
  });
});

// ---------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------

test("looksLikeObjectId", () => {
  assert.equal(looksLikeObjectId(makeId()), true);
  assert.equal(looksLikeObjectId("not-an-id"), false);
  assert.equal(looksLikeObjectId(""), false);
  assert.equal(looksLikeObjectId(null), false);
  assert.equal(looksLikeObjectId(undefined), false);
  assert.equal(looksLikeObjectId(makeId() + "0"), false);
});

test("normalizeRoles cleans, lowercases and removes duplicates", () => {
  assert.deepEqual(normalizeRoles([" Admin ", "admin", "DESIGNER"]), [
    "admin",
    "designer",
  ]);
  assert.deepEqual(normalizeRoles(["", 5, null, "rider"]), ["rider"]);
  assert.deepEqual(normalizeRoles("admin"), []);
  assert.deepEqual(normalizeRoles(undefined), []);
});

test("idsMatch needs two real, equal ids", () => {
  const id = makeId();
  assert.equal(idsMatch(id, id), true);
  assert.equal(idsMatch(id, id.toUpperCase()), true);
  assert.equal(idsMatch(id, makeId()), false);
  assert.equal(idsMatch(null, null), false);
  assert.equal(idsMatch(undefined, id), false);
  assert.equal(idsMatch("abc", "abc"), false);
});

// ---------------------------------------------------------------
// Actor and business checks
// ---------------------------------------------------------------

test("assertActorAndBusiness accepts a matching actor", () => {
  const actor = { id: makeId(), roles: ["secretary"], businessId };
  assert.doesNotThrow(() => assertActorAndBusiness(order, actor));
});

test("assertActorAndBusiness reports another business as not found", () => {
  const actor = { id: makeId(), roles: ["admin"], businessId: makeId() };
  assert.throws(() => assertActorAndBusiness(order, actor), {
    code: "ORDER_BUSINESS_MISMATCH",
    statusCode: 404,
  });
});

test("assertActorAndBusiness refuses a missing order", () => {
  const actor = { id: makeId(), roles: ["admin"], businessId };
  assert.throws(() => assertActorAndBusiness(null, actor), {
    code: "ORDER_NOT_FOUND",
  });
});

test("assertActorAndBusiness refuses a broken actor", () => {
  const good = { id: makeId(), roles: ["admin"], businessId };
  const broken = [
    null,
    { ...good, id: "nope" },
    { ...good, businessId: undefined },
    { ...good, roles: [] },
    { ...good, roles: "admin" },
  ];
  for (const actor of broken) {
    assert.throws(() => assertActorAndBusiness(order, actor), {
      code: "ORDER_ACTOR_INVALID",
    });
  }
});

test("assertActorAndBusiness can raise submission errors instead", () => {
  const actor = { id: makeId(), roles: ["admin"], businessId: makeId() };
  assert.throws(
    () => assertActorAndBusiness(order, actor, OrderSubmissionError),
    (error) => error instanceof OrderSubmissionError
  );
});

// ---------------------------------------------------------------
// Error classes
// ---------------------------------------------------------------

test("order errors carry a name, code, status and details", () => {
  const error = new OrderTransitionError("Nope.", "SOME_CODE", 403, [
    { field: "x", message: "y" },
  ]);
  assert.equal(error.name, "OrderTransitionError");
  assert.equal(error.code, "SOME_CODE");
  assert.equal(error.statusCode, 403);
  assert.deepEqual(error.details, [{ field: "x", message: "y" }]);
  assert.ok(error instanceof OrderRuleError);
  assert.ok(error instanceof Error);
});

test("order errors default to status 400 and no details", () => {
  const error = new OrderSubmissionError("Bad.", "BAD");
  assert.equal(error.name, "OrderSubmissionError");
  assert.equal(error.statusCode, 400);
  assert.deepEqual(error.details, []);
  assert.ok(error instanceof OrderRuleError);
});