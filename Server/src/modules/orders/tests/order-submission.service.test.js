
import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { ORDER_STATUSES as S } from "../order.constants.js";

import {
  assertSubmissionPermission,
  validateDraftForSubmission,
  
} from "../services/order-submission.service.js";

const businessId = new mongoose.Types.ObjectId();
const customerId = new mongoose.Types.ObjectId();
const otherCustomerId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const secretaryId = new mongoose.Types.ObjectId();
const otherBusinessId = new mongoose.Types.ObjectId();

// Create a minimal order-like object for permission tests.
const makeOrder = ({
  business = businessId,
  customer = customerId,
  customerType = "registered",
} = {}) => ({
  businessId: business,
  customerId: customer,
  customerType,
});

// Create an actor in the shape expected by the service.
const makeActor = ({
  id = customerId,
  roles = ["customer"],
  business = businessId,
} = {}) => ({
  id,
  roles,
  businessId: business,
});

test("the owning customer can submit their registered order", () => {
  const order = makeOrder();

  assert.doesNotThrow(() => {
    assertSubmissionPermission(
      order,
      makeActor()
    );
  });
});

test("a customer cannot submit another customer's order", () => {
  const order = makeOrder();

  assert.throws(
    () => {
      assertSubmissionPermission(
        order,
        makeActor({ id: otherCustomerId })
      );
    },
    {
      name: "OrderSubmissionError",
      code: "CUSTOMER_ORDER_OWNERSHIP_REQUIRED",
    }
  );
});

test("a customer cannot submit a walk-in order", () => {
  const order = makeOrder({
    customer: null,
    customerType: "walk_in",
  });

  assert.throws(
    () => {
      assertSubmissionPermission(order, makeActor());
    },
    {
      name: "OrderSubmissionError",
      code: "CUSTOMER_ACCOUNT_ORDER_REQUIRED",
    }
  );
});

test("Secretary can submit a walk-in order", () => {
  const order = makeOrder({
    customer: null,
    customerType: "walk_in",
  });

  assert.doesNotThrow(() => {
    assertSubmissionPermission(
      order,
      makeActor({
        id: secretaryId,
        roles: ["secretary"],
      })
    );
  });
});

test("Admin can submit a walk-in order", () => {
  const order = makeOrder({
    customer: null,
    customerType: "walk_in",
  });

  assert.doesNotThrow(() => {
    assertSubmissionPermission(
      order,
      makeActor({
        id: adminId,
        roles: ["admin"],
      })
    );
  });
});

test("a staff member from another business cannot submit the order", () => {
  const order = makeOrder();

  assert.throws(
    () => {
      assertSubmissionPermission(
        order,
        makeActor({
          id: adminId,
          roles: ["admin"],
          business: otherBusinessId,
        })
      );
    },
    {
      name: "OrderSubmissionError",
      code: "ORDER_BUSINESS_MISMATCH",
    }
  );
});

test("a designer without Secretary or Admin role cannot submit a draft", () => {
  const order = makeOrder();

  assert.throws(
    () => {
      assertSubmissionPermission(
        order,
        makeActor({
          id: adminId,
          roles: ["designer"],
        })
      );
    },
    {
      name: "OrderSubmissionError",
      code: "ORDER_SUBMISSION_FORBIDDEN",
    }
  );
});

test("submission validation temporarily uses submitted status", async () => {
  const order = {
    status: S.DRAFT,
    orderNumber: null,
    orderYear: null,
    orderSequence: null,
    submittedAt: null,

    // This stub represents the Mongoose document's validate method.
    // It confirms that the helper temporarily supplies submitted values.
    validate: async function validate() {
      assert.equal(this.status, S.REQUESTED);
      assert.equal(this.orderNumber, "DPR-2000-000001");
      assert.equal(this.orderYear, 2000);
      assert.equal(this.orderSequence, 1);
      assert.ok(this.submittedAt instanceof Date);
    },
  };

  await validateDraftForSubmission(order);

  // The helper must restore all original draft values afterwards.
  assert.equal(order.status, S.DRAFT);
  assert.equal(order.orderNumber, null);
  assert.equal(order.orderYear, null);
  assert.equal(order.orderSequence, null);
  assert.equal(order.submittedAt, null);
});

test("submission validation restores draft values even if validation fails", async () => {
  const order = {
    status: S.DRAFT,
    orderNumber: null,
    orderYear: null,
    orderSequence: null,
    submittedAt: null,

    validate: async () => {
      const error = new Error("Invalid order");
      error.name = "ValidationError";
      throw error;
    },
  };

  await assert.rejects(
    validateDraftForSubmission(order),
    { name: "ValidationError" }
  );

  assert.equal(order.status, S.DRAFT);
  assert.equal(order.orderNumber, null);
  assert.equal(order.orderYear, null);
  assert.equal(order.orderSequence, null);
  assert.equal(order.submittedAt, null);
});
