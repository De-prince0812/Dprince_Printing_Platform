import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { ORDER_STATUSES as S } from "../order.constants.js";
import {
  getAllowedRoles,
} from "../order-transitions.js";
import {
  transitionOrder,
  OrderTransitionError,
} from "../services/order-transition.service.js";

const businessId = new mongoose.Types.ObjectId();
const customerId = new mongoose.Types.ObjectId();
const designerId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const otherBusinessId = new mongoose.Types.ObjectId();

function makeOrder({
  status = S.REQUESTED,
  customer = customerId,
  business = businessId,
} = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    businessId: business,
    customerId: customer,
    status,
    statusHistory: [],
    save: async function save() {
      return this;
    },
  };
}

function makeActor({
  id = designerId,
  roles = ["designer"],
  business = businessId,
} = {}) {
  return {
    id,
    roles,
    businessId: business,
  };
}

test("transition table allows designer to move Requested to In Design", () => {
  assert.deepEqual(
    getAllowedRoles(S.REQUESTED, S.IN_DESIGN),
    ["designer", "admin"]
  );
});

test("transition table keeps proof approval customer-only", () => {
  assert.deepEqual(
    getAllowedRoles(S.PROOF_SENT, S.PROOF_APPROVED),
    ["customer"]
  );
});

test("transition table keeps quote rejection customer-only", () => {
  assert.deepEqual(
    getAllowedRoles(S.QUOTE_SENT, S.QUOTE_REJECTED),
    ["customer"]
  );
});

test("Admin can perform a staff-side transition", async () => {
  const order = makeOrder({
    status: S.REQUESTED,
  });

  const result = await transitionOrder({
    order,
    toStatus: S.IN_DESIGN,
    actor: makeActor({
      id: adminId,
      roles: ["admin"],
    }),
  });

  assert.equal(result.status, S.IN_DESIGN);
  assert.equal(result.statusHistory.length, 1);
  assert.equal(result.statusHistory[0].fromStatus, S.REQUESTED);
  assert.equal(result.statusHistory[0].toStatus, S.IN_DESIGN);
  assert.equal(String(result.statusHistory[0].actorId), String(adminId));
});

test("a designer can perform an assigned-role transition", async () => {
  const order = makeOrder();

  const result = await transitionOrder({
    order,
    toStatus: S.IN_DESIGN,
    actor: makeActor(),
  });

  assert.equal(result.status, S.IN_DESIGN);
});

test("a customer cannot perform a staff-side transition", async () => {
  const order = makeOrder();

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.IN_DESIGN,
      actor: makeActor({
        id: customerId,
        roles: ["customer"],
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "ORDER_TRANSITION_FORBIDDEN",
    }
  );
});

test("Admin cannot approve a proof on behalf of a customer", async () => {
  const order = makeOrder({
    status: S.PROOF_SENT,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.PROOF_APPROVED,
      actor: makeActor({
        id: adminId,
        roles: ["admin"],
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "CUSTOMER_ACTION_REQUIRED",
    }
  );
});

test("only the owning customer can approve their proof", async () => {
  const order = makeOrder({
    status: S.PROOF_SENT,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.PROOF_APPROVED,
      actor: makeActor({
        id: new mongoose.Types.ObjectId(),
        roles: ["customer"],
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED",
    }
  );
});

test("a customer cannot update an order belonging to another business", async () => {
  const order = makeOrder({
    status: S.PROOF_SENT,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.PROOF_APPROVED,
      actor: makeActor({
        id: customerId,
        roles: ["customer"],
        business: otherBusinessId,
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "ORDER_BUSINESS_MISMATCH",
    }
  );
});

test("production cannot start through the generic transition service", async () => {
  const order = makeOrder({
    status: S.PAYMENT_CONFIRMED,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.IN_PRODUCTION,
      actor: makeActor({
        roles: ["admin"],
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "PRODUCTION_GATE_REQUIRES_VERIFICATION",
    }
  );
});

test("production cannot start even if a caller supplies approval booleans", async () => {
  const order = makeOrder({
    status: S.PAYMENT_CONFIRMED,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.IN_PRODUCTION,
      actor: makeActor({
        roles: ["admin"],
      }),
      proofApproved: true,
      paymentFullyConfirmed: true,
    }),
    {
      name: "OrderTransitionError",
      code: "PRODUCTION_GATE_REQUIRES_VERIFICATION",
    }
  );
});

test("a transition cannot cross business boundaries", async () => {
  const order = makeOrder();

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.IN_DESIGN,
      actor: makeActor({
        roles: ["designer"],
        business: otherBusinessId,
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "ORDER_BUSINESS_MISMATCH",
    }
  );
});

test("a transition that requires a reason rejects an empty reason", async () => {
  const order = makeOrder({
    status: S.PROOF_SENT,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.CHANGES_REQUESTED,
      actor: makeActor({
        id: customerId,
        roles: ["customer"],
      }),
      reason: "   ",
    }),
    {
      name: "OrderTransitionError",
      code: "TRANSITION_REASON_REQUIRED",
    }
  );
});

test("a valid customer change request records its reason and history", async () => {
  const order = makeOrder({
    status: S.PROOF_SENT,
  });

  const result = await transitionOrder({
    order,
    toStatus: S.CHANGES_REQUESTED,
    actor: makeActor({
      id: customerId,
      roles: ["customer"],
    }),
    reason: "Please correct the spelling on the design.",
  });

  assert.equal(result.status, S.CHANGES_REQUESTED);
  assert.equal(result.statusHistory.length, 1);
  assert.equal(
    result.statusHistory[0].reason,
    "Please correct the spelling on the design."
  );
});

test("a stale concurrent update is reported as a conflict", async () => {
  const order = makeOrder({
    status: S.REQUESTED,
  });

  order.save = async () => {
    const error = new Error("Version conflict");
    error.name = "VersionError";
    throw error;
  };

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.IN_DESIGN,
      actor: makeActor(),
    }),
    {
      name: "OrderTransitionError",
      code: "ORDER_CONCURRENT_UPDATE",
    }
  );
});

test("same-status transitions are rejected", async () => {
  const order = makeOrder({
    status: S.REQUESTED,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.REQUESTED,
      actor: makeActor(),
    }),
    {
      name: "OrderTransitionError",
      code: "ORDER_ALREADY_IN_STATUS",
    }
  );
});

test("unknown transitions are rejected", async () => {
  const order = makeOrder({
    status: S.REQUESTED,
  });

  await assert.rejects(
    transitionOrder({
      order,
      toStatus: S.COMPLETED,
      actor: makeActor({
        roles: ["admin"],
      }),
    }),
    {
      name: "OrderTransitionError",
      code: "INVALID_ORDER_TRANSITION",
    }
  );
});