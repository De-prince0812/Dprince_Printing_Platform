import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  canAccessFile,
  FILE_ACTIONS,
} from "../services/file-access.service.js";

const BUSINESS = "business-1";

const user = (
  roles,
  id = "user-1",
  businessId = BUSINESS
) => ({
  id,
  roles,
  businessId,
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

const assignedTo = (list) =>
  async ({ user: actor, orderId, role }) =>
    list.some(
      (assignment) =>
        assignment.userId === actor.id &&
        assignment.orderId === orderId &&
        assignment.role === role
    );

const can = (actor, target, options = {}) =>
  canAccessFile({
    user: actor,
    file: target,
    ...options,
  });

describe("business and basic safety", () => {
  it("denies access across businesses, even for Admin", async () => {
    assert.equal(
      await can(
        user(["admin"], "admin-1", "business-2"),
        file()
      ),
      false
    );
  });

  it("denies a missing user or file", async () => {
    assert.equal(
      await canAccessFile({
        user: null,
        file: file(),
      }),
      false
    );

    assert.equal(
      await canAccessFile({
        user: user(["admin"]),
        file: null,
      }),
      false
    );
  });

  it("denies an unknown action", async () => {
    assert.equal(
      await can(user(["admin"]), file(), {
        action: "edit",
      }),
      false
    );
  });

  it("denies an unknown file category", async () => {
    assert.equal(
      await can(
        user(["admin"]),
        file({ category: "unknown_category" })
      ),
      false
    );
  });
});

describe("Admin", () => {
  it("may view and download any file in the business", async () => {
    for (const category of [
      "customer_upload",
      "design",
      "proof",
      "approved_proof",
      "production_file",
      "completed_job_file",
      "transfer_receipt",
      "chat_attachment",
      "saved_artwork",
    ]) {
      const target = file({ category });

      assert.equal(
        await can(user(["admin"]), target),
        true,
        category
      );

      assert.equal(
        await can(user(["admin"]), target, {
          action: FILE_ACTIONS.DOWNLOAD,
        }),
        true,
        category
      );
    }
  });

  it("may view a deleted file record but cannot download it", async () => {
    const target = file({
      deletionStatus: "deleted",
    });

    assert.equal(
      await can(user(["admin"]), target, {
        action: FILE_ACTIONS.VIEW,
      }),
      true
    );

    assert.equal(
      await can(user(["admin"]), target, {
        action: FILE_ACTIONS.DOWNLOAD,
      }),
      false
    );
  });
});

describe("Customer", () => {
  it("may open their own permitted files", async () => {
    const customer = user(["customer"], "customer-1");

    assert.equal(
      await can(
        customer,
        file({ ownerId: "customer-1" })
      ),
      true
    );
  });

  it("needs a passing order check for proofs and approved proofs", async () => {
    const customer = user(["customer"], "customer-1");
    const broken = async () => {
      throw new Error("Database unavailable");
    };

    for (const category of ["proof", "approved_proof"]) {
      const target = file({ category, orderId: "order-1" });
      const attempt = (isCustomerOrderFile) =>
        can(customer, target, {
          action: FILE_ACTIONS.DOWNLOAD,
          isCustomerOrderFile,
        });

      assert.equal(await attempt(undefined), false, category);
      assert.equal(await attempt(async () => false), false, category);
      assert.equal(await attempt(broken), false, category);
      assert.equal(await attempt(async () => true), true, category);
    }
  });

  it("may not open another customer's files", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-2"),
        file({ ownerId: "customer-1" })
      ),
      false
    );
  });

  it("may not open internal production files", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-1"),
        file({
          ownerId: "customer-1",
          category: "production_file",
        })
      ),
      false
    );
  });

  it("may open their own transfer receipt", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-1"),
        file({
          ownerId: "customer-1",
          category: "transfer_receipt",
        })
      ),
      true
    );
  });

  it("may not open their own deleted file", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-1"),
        file({
          ownerId: "customer-1",
          deletionStatus: "deleted",
        })
      ),
      false
    );
  });
});

describe("Secretary", () => {
  const secretary = user(["secretary"], "sec-1");

  const eligibleOrder = async ({ user: actor, orderId }) =>
    actor.businessId === BUSINESS &&
    ["walk-in-order", "registered-order"].includes(orderId);

  it("may open customer uploads with or without an order", async () => {
    assert.equal(
      await can(
        secretary,
        file({
          ownerId: "customer-1",
          orderId: null,
        })
      ),
      true
    );

    assert.equal(
      await can(
        secretary,
        file({
          ownerId: "customer-9",
          orderId: "order-1",
        })
      ),
      true
    );
  });

  it("may open customer transfer receipts", async () => {
    assert.equal(
      await can(
        secretary,
        file({
          category: "transfer_receipt",
          ownerId: "customer-7",
        })
      ),
      true
    );
  });

  it("may view and download approved locked final designs on walk-in orders", async () => {
    const target = file({
      category: "approved_proof",
      orderId: "walk-in-order",
      isApproved: true,
      isLocked: true,
    });

    assert.equal(
      await can(secretary, target, {
        isEligibleOrder: eligibleOrder,
      }),
      true
    );

    assert.equal(
      await can(secretary, target, {
        action: FILE_ACTIONS.DOWNLOAD,
        isEligibleOrder: eligibleOrder,
      }),
      true
    );
  });

  it("may view and download approved locked final designs on registered orders", async () => {
    const target = file({
      category: "approved_proof",
      orderId: "registered-order",
      isApproved: true,
      isLocked: true,
    });

    assert.equal(
      await can(secretary, target, {
        isEligibleOrder: eligibleOrder,
      }),
      true
    );

    assert.equal(
      await can(secretary, target, {
        action: FILE_ACTIONS.DOWNLOAD,
        isEligibleOrder: eligibleOrder,
      }),
      true
    );
  });

  it("may not open an approved design without a linked order", async () => {
    assert.equal(
      await can(
        secretary,
        file({
          category: "approved_proof",
          orderId: null,
          isApproved: true,
          isLocked: true,
        }),
        { isEligibleOrder: eligibleOrder }
      ),
      false
    );
  });

  it("may not open an approved design from another business", async () => {
    assert.equal(
      await can(
        user(["secretary"], "sec-2", "business-2"),
        file({
          category: "approved_proof",
          orderId: "registered-order",
          isApproved: true,
          isLocked: true,
        }),
        { isEligibleOrder: eligibleOrder }
      ),
      false
    );
  });

  it("may not open an unapproved proof on a walk-in order", async () => {
    assert.equal(
      await can(
        secretary,
        file({
          category: "approved_proof",
          orderId: "walk-in-order",
          isApproved: false,
          isLocked: false,
        }),
        { isEligibleOrder: eligibleOrder }
      ),
      false
    );
  });

  it("may not open an unlocked approved proof", async () => {
    assert.equal(
      await can(
        secretary,
        file({
          category: "approved_proof",
          orderId: "walk-in-order",
          isApproved: true,
          isLocked: false,
        }),
        { isEligibleOrder: eligibleOrder }
      ),
      false
    );
  });

  it("may not open working designs, ordinary proofs or production files", async () => {
    for (const category of [
      "design",
      "proof",
      "production_file",
      "completed_job_file",
      "chat_attachment",
      "saved_artwork",
    ]) {
      assert.equal(
        await can(
          secretary,
          file({
            category,
            orderId: "walk-in-order",
          }),
          { isEligibleOrder: eligibleOrder }
        ),
        false,
        category
      );
    }
  });

  it("denies approved designs when order lookup fails", async () => {
    const brokenLookup = async () => {
      throw new Error("Database unavailable");
    };

    assert.equal(
      await can(
        secretary,
        file({
          category: "approved_proof",
          orderId: "registered-order",
          isApproved: true,
          isLocked: true,
        }),
        { isEligibleOrder: brokenLookup }
      ),
      false
    );
  });

  it("does not download a file approved for deletion", async () => {
    assert.equal(
      await can(
        secretary,
        file({
          category: "approved_proof",
          orderId: "registered-order",
          isApproved: true,
          isLocked: true,
          deletionStatus: "approved",
        }),
        {
          action: FILE_ACTIONS.DOWNLOAD,
          isEligibleOrder: eligibleOrder,
        }
      ),
      false
    );
  });
});

describe("Designer", () => {
  const designer = user(["designer"], "des-1");

  const checker = assignedTo([
    {
      userId: "des-1",
      orderId: "order-1",
      role: "designer",
    },
  ]);

  it("may open uploads, designs and proofs for an assigned order", async () => {
    for (const category of [
      "customer_upload",
      "design",
      "proof",
    ]) {
      assert.equal(
        await can(
          designer,
          file({
            category,
            orderId: "order-1",
          }),
          { isAssigned: checker }
        ),
        true,
        category
      );
    }
  });

  it("may not open files for an unassigned order", async () => {
    assert.equal(
      await can(
        designer,
        file({ orderId: "order-2" }),
        { isAssigned: checker }
      ),
      false
    );
  });

  it("may not open files without an order", async () => {
    assert.equal(
      await can(
        designer,
        file({ orderId: null }),
        { isAssigned: checker }
      ),
      false
    );
  });

  it("may open the locked approved proof of an assigned order only", async () => {
    const approved = (orderId) =>
      file({ category: "approved_proof", orderId, isApproved: true, isLocked: true });
    const options = { isAssigned: checker, action: FILE_ACTIONS.DOWNLOAD };

    assert.equal(await can(designer, approved("order-1"), options), true);
    assert.equal(await can(designer, approved("order-2"), options), false);
  });

  it("may not open unlocked approved proofs or production files", async () => {
    for (const category of [
      "approved_proof",
      "production_file",
      "transfer_receipt",
      "completed_job_file",
    ]) {
      assert.equal(
        await can(
          designer,
          file({
            category,
            orderId: "order-1",
          }),
          { isAssigned: checker }
        ),
        false,
        category
      );
    }
  });
});

describe("Production operator", () => {
  const operator = user(["operator"], "op-1");

  const checker = assignedTo([
    {
      userId: "op-1",
      orderId: "order-1",
      role: "operator",
    },
  ]);

  it("may open a locked approved proof for an assigned order", async () => {
    assert.equal(
      await can(
        operator,
        file({
          category: "approved_proof",
          orderId: "order-1",
          isApproved: true,
          isLocked: true,
        }),
        { isAssigned: checker }
      ),
      true
    );
  });

  it("may not open an unapproved or unlocked proof", async () => {
    assert.equal(
      await can(
        operator,
        file({
          category: "approved_proof",
          orderId: "order-1",
          isApproved: true,
          isLocked: false,
        }),
        { isAssigned: checker }
      ),
      false
    );

    assert.equal(
      await can(
        operator,
        file({
          category: "approved_proof",
          orderId: "order-1",
          isApproved: false,
          isLocked: false,
        }),
        { isAssigned: checker }
      ),
      false
    );
  });

  it("may open a production file for an assigned order", async () => {
    assert.equal(
      await can(
        operator,
        file({
          category: "production_file",
          orderId: "order-1",
        }),
        { isAssigned: checker }
      ),
      true
    );
  });

  it("may not open customer uploads, designs, proofs or receipts", async () => {
    for (const category of [
      "customer_upload",
      "transfer_receipt",
      "design",
      "proof",
    ]) {
      assert.equal(
        await can(
          operator,
          file({
            category,
            orderId: "order-1",
          }),
          { isAssigned: checker }
        ),
        false,
        category
      );
    }
  });

  it("may not open files for an unassigned order", async () => {
    assert.equal(
      await can(
        operator,
        file({
          category: "production_file",
          orderId: "order-2",
        }),
        { isAssigned: checker }
      ),
      false
    );
  });
});

describe("Rider", () => {
  it("may not open any file", async () => {
    const rider = user(["rider"], "rid-1");
    const everyone = async () => true;

    for (const category of [
      "customer_upload",
      "design",
      "proof",
      "approved_proof",
      "production_file",
      "completed_job_file",
      "transfer_receipt",
      "chat_attachment",
      "saved_artwork",
    ]) {
      assert.equal(
        await can(
          rider,
          file({
            category,
            orderId: "order-1",
          }),
          {
            isAssigned: everyone,
            isEligibleOrder: everyone,
          }
        ),
        false,
        category
      );
    }
  });
});

describe("combined roles", () => {
  it("a Designer who is also an Operator gets both sets of access", async () => {
    const both = user(
      ["designer", "operator"],
      "staff-1"
    );

    const checker = assignedTo([
      {
        userId: "staff-1",
        orderId: "order-1",
        role: "designer",
      },
      {
        userId: "staff-1",
        orderId: "order-1",
        role: "operator",
      },
    ]);

    assert.equal(
      await can(
        both,
        file({
          category: "design",
          orderId: "order-1",
        }),
        { isAssigned: checker }
      ),
      true
    );

    assert.equal(
      await can(
        both,
        file({
          category: "production_file",
          orderId: "order-1",
        }),
        { isAssigned: checker }
      ),
      true
    );
  });

  it("a Secretary who is also a Designer gets both sets of access", async () => {
    const both = user(
      ["secretary", "designer"],
      "staff-2"
    );

    const noAssignments = assignedTo([]);

    assert.equal(
      await can(
        both,
        file({ category: "transfer_receipt" }),
        { isAssigned: noAssignments }
      ),
      true
    );

    assert.equal(
      await can(
        both,
        file({
          category: "design",
          orderId: "order-1",
        }),
        { isAssigned: noAssignments }
      ),
      false
    );
  });
});

describe("failing safely", () => {
  it("denies access when assignment lookup fails", async () => {
    const broken = async () => {
      throw new Error("Database unavailable");
    };

    assert.equal(
      await can(
        user(["designer"]),
        file({
          category: "design",
          orderId: "order-1",
        }),
        { isAssigned: broken }
      ),
      false
    );
  });

  it("denies assignment-based access when no lookup is provided", async () => {
    assert.equal(
      await can(
        user(["designer"]),
        file({
          category: "design",
          orderId: "order-1",
        })
      ),
      false
    );

    assert.equal(
      await can(
        user(["operator"]),
        file({
          category: "production_file",
          orderId: "order-1",
        })
      ),
      false
    );
  });

  it("denies a user who has no roles", async () => {
    assert.equal(
      await can(user([]), file()),
      false
    );

    assert.equal(
      await can(
        {
          id: "x",
          businessId: BUSINESS,
        },
        file()
      ),
      false
    );
  });
});
