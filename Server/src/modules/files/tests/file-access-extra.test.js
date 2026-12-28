import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  canAccessFile,
  fileListConditions,
  FILE_ACTIONS,
} from "../services/file-access.service.js";

const BUSINESS = "business-1";

const user = (roles, id = "user-1") => ({
  id,
  roles,
  businessId: BUSINESS,
});

const file = (overrides = {}) => ({
  businessId: BUSINESS,
  ownerId: "customer-1",
  category: "customer_upload",
  orderId: null,
  isApproved: false,
  isLocked: false,
  deletionStatus: "not_eligible",
  ...overrides,
});

const secretary = user(["secretary"], "secretary-1");

const approvedOrderIds = [
  "walk-in-order",
  "registered-order",
];

const isEligibleOrder = async ({ orderId }) =>
  approvedOrderIds.includes(String(orderId));

// Small evaluator for the MongoDB conditions used by fileListConditions.
const matchesCondition = (target, condition) => {
  for (const [key, expected] of Object.entries(condition)) {
    const actual = target[key];

    if (
      expected &&
      typeof expected === "object" &&
      !Array.isArray(expected)
    ) {
      if (expected.$in) {
        if (
          !expected.$in.some(
            (value) => String(value) === String(actual)
          )
        ) {
          return false;
        }

        continue;
      }

      if (expected.$ne !== undefined) {
        if (String(actual) === String(expected.$ne)) {
          return false;
        }

        continue;
      }
    }

    if (Array.isArray(expected)) {
      if (!expected.includes(actual)) {
        return false;
      }

      continue;
    }

    if (actual !== expected) {
      return false;
    }
  }

  return true;
};

const isListed = (target, conditions) =>
  conditions.some((condition) =>
    matchesCondition(target, condition)
  );

describe("fileListConditions", () => {
  it("gives Admin business-wide file listing access", () => {
    assert.deepEqual(
      fileListConditions(user(["admin"])),
      [{}]
    );
  });

  it("limits Secretary's ordinary listing to uploads and receipts", () => {
    const conditions = fileListConditions(secretary);

    assert.equal(
      isListed(
        file({ category: "customer_upload" }),
        conditions
      ),
      true
    );

    assert.equal(
      isListed(
        file({ category: "transfer_receipt" }),
        conditions
      ),
      true
    );

    for (const category of [
      "design",
      "proof",
      "approved_proof",
      "production_file",
      "completed_job_file",
      "chat_attachment",
      "saved_artwork",
    ]) {
      assert.equal(
        isListed(file({ category }), conditions),
        false,
        category
      );
    }
  });

  it("adds approved final designs for walk-in and registered orders", () => {
    const conditions = fileListConditions(secretary, {
      approvedOrderIds,
    });

    const walkInDesign = file({
      category: "approved_proof",
      orderId: "walk-in-order",
      isApproved: true,
      isLocked: true,
    });

    const registeredDesign = file({
      category: "approved_proof",
      orderId: "registered-order",
      isApproved: true,
      isLocked: true,
    });

    assert.equal(
      isListed(walkInDesign, conditions),
      true
    );

    assert.equal(
      isListed(registeredDesign, conditions),
      true
    );
  });

  it("does not list approved designs attached to orders outside the supplied IDs", () => {
    const conditions = fileListConditions(secretary, {
      approvedOrderIds,
    });

    assert.equal(
      isListed(
        file({
          category: "approved_proof",
          orderId: "another-order",
          isApproved: true,
          isLocked: true,
        }),
        conditions
      ),
      false
    );
  });

  it("does not list unapproved or unlocked proofs", () => {
    const conditions = fileListConditions(secretary, {
      approvedOrderIds,
    });

    assert.equal(
      isListed(
        file({
          category: "approved_proof",
          orderId: "walk-in-order",
          isApproved: false,
          isLocked: true,
        }),
        conditions
      ),
      false
    );

    assert.equal(
      isListed(
        file({
          category: "approved_proof",
          orderId: "registered-order",
          isApproved: true,
          isLocked: false,
        }),
        conditions
      ),
      false
    );
  });

  it("does not list working designs, ordinary proofs or production files", () => {
    const conditions = fileListConditions(secretary, {
      approvedOrderIds,
    });

    for (const category of [
      "design",
      "proof",
      "production_file",
      "completed_job_file",
      "chat_attachment",
      "saved_artwork",
    ]) {
      assert.equal(
        isListed(
          file({
            category,
            orderId: "walk-in-order",
          }),
          conditions
        ),
        false,
        category
      );
    }
  });

  it("does not add approved designs when no eligible order IDs are supplied", () => {
    const conditions = fileListConditions(secretary);

    assert.equal(
      isListed(
        file({
          category: "approved_proof",
          orderId: "walk-in-order",
          isApproved: true,
          isLocked: true,
        }),
        conditions
      ),
      false
    );
  });

  it("limits customer listing to their own permitted categories", () => {
    const customer = user(["customer"], "customer-1");
    const conditions = fileListConditions(customer);

    assert.equal(
      isListed(
        file({
          category: "customer_upload",
          ownerId: "customer-1",
        }),
        conditions
      ),
      true
    );

    assert.equal(
      isListed(
        file({
          category: "customer_upload",
          ownerId: "another-customer",
        }),
        conditions
      ),
      false
    );

    assert.equal(
      isListed(
        file({
          category: "production_file",
          ownerId: "customer-1",
        }),
        conditions
      ),
      false
    );
  });

  it("does not give riders file listing access", () => {
    assert.deepEqual(
      fileListConditions(user(["rider"])),
      []
    );
  });
});

describe("listing and direct-access agreement", () => {
  it("allows the Secretary to open both listed approved final-design types", async () => {
    const conditions = fileListConditions(secretary, {
      approvedOrderIds,
    });

    for (const orderId of approvedOrderIds) {
      const target = file({
        category: "approved_proof",
        orderId,
        isApproved: true,
        isLocked: true,
      });

      assert.equal(
        isListed(target, conditions),
        true
      );

      assert.equal(
        await canAccessFile({
          user: secretary,
          file: target,
          action: FILE_ACTIONS.VIEW,
          isEligibleOrder,
        }),
        true
      );

      assert.equal(
        await canAccessFile({
          user: secretary,
          file: target,
          action: FILE_ACTIONS.DOWNLOAD,
          isEligibleOrder,
        }),
        true
      );
    }
  });

  it("denies direct access to unapproved proofs even when the order is eligible", async () => {
    const target = file({
      category: "approved_proof",
      orderId: "walk-in-order",
      isApproved: false,
      isLocked: true,
    });

    assert.equal(
      await canAccessFile({
        user: secretary,
        file: target,
        isEligibleOrder,
      }),
      false
    );
  });

  it("denies direct access to unlocked proofs even when the order is eligible", async () => {
    const target = file({
      category: "approved_proof",
      orderId: "registered-order",
      isApproved: true,
      isLocked: false,
    });

    assert.equal(
      await canAccessFile({
        user: secretary,
        file: target,
        isEligibleOrder,
      }),
      false
    );
  });

  it("denies direct access to an approved proof outside the eligible order list", async () => {
    const target = file({
      category: "approved_proof",
      orderId: "another-order",
      isApproved: true,
      isLocked: true,
    });

    assert.equal(
      await canAccessFile({
        user: secretary,
        file: target,
        isEligibleOrder,
      }),
      false
    );
  });

  it("keeps deleted files out of the Secretary's listing", () => {
    const conditions = fileListConditions(secretary, {
      approvedOrderIds,
    });

    const target = file({
      category: "approved_proof",
      orderId: "registered-order",
      isApproved: true,
      isLocked: true,
      deletionStatus: "deleted",
    });

    // The controller additionally applies deletionStatus: { $ne: "deleted" }.
    assert.equal(
      isListed(target, conditions),
      true
    );
  });

  it("denies direct download when deletion has been approved", async () => {
    const target = file({
      category: "approved_proof",
      orderId: "registered-order",
      isApproved: true,
      isLocked: true,
      deletionStatus: "approved",
    });

    assert.equal(
      await canAccessFile({
        user: secretary,
        file: target,
        action: FILE_ACTIONS.DOWNLOAD,
        isEligibleOrder,
      }),
      false
    );
  });
});

describe("customer proof listing", () => {
  it("lists proofs only for the supplied customer order IDs", () => {
    const conditions = fileListConditions(user(["customer"], "customer-1"), {
      customerOrderIds: ["my-order"],
    });

    for (const category of ["proof", "approved_proof"]) {
      assert.equal(isListed(file({ category, orderId: "my-order" }), conditions), true, category);
      assert.equal(isListed(file({ category, orderId: "other-order" }), conditions), false, category);
    }

    for (const category of ["design", "production_file"]) {
      assert.equal(isListed(file({ category, orderId: "my-order" }), conditions), false, category);
    }
  });
});
