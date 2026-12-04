import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  canAccessFile,
  FILE_ACTIONS,
} from "../services/file-access.service.js";

const BUSINESS = "business-1";

const user = (roles, id = "user-1", businessId = BUSINESS) => ({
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

// A stand-in for "which staff member is assigned to which order".
const assignedTo = (list) => async ({ user, orderId, role }) =>
  list.some((a) => a.userId === user.id && a.orderId === orderId && a.role === role);

const can = (u, f, options = {}) => canAccessFile({ user: u, file: f, ...options });

describe("business and basic safety", () => {
  it("denies access across businesses, even for the Admin", async () => {
    assert.equal(await can(user(["admin"], "a", "business-2"), file()), false);
  });

  it("denies a missing user or a missing file", async () => {
    assert.equal(await canAccessFile({ user: null, file: file() }), false);
    assert.equal(await canAccessFile({ user: user(["admin"]), file: null }), false);
  });

  it("denies an unknown action", async () => {
    assert.equal(await can(user(["admin"]), file(), { action: "edit" }), false);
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
      const f = file({ category });
      assert.equal(await can(user(["admin"]), f), true, category);
      assert.equal(await can(user(["admin"]), f, { action: FILE_ACTIONS.DOWNLOAD }), true, category);
    }
  });

  it("may view a deleted file's record but cannot download it", async () => {
    const f = file({ deletionStatus: "deleted" });
    assert.equal(await can(user(["admin"]), f, { action: FILE_ACTIONS.VIEW }), true);
    assert.equal(await can(user(["admin"]), f, { action: FILE_ACTIONS.DOWNLOAD }), false);
  });
});

describe("Customer", () => {
  it("may open their own files", async () => {
    const me = user(["customer"], "customer-1");
    assert.equal(await can(me, file({ ownerId: "customer-1" })), true);
    assert.equal(
      await can(me, file({ ownerId: "customer-1", category: "approved_proof" }), {
        action: FILE_ACTIONS.DOWNLOAD,
      }),
      true
    );
  });

  it("may not open another customer's files", async () => {
    assert.equal(
      await can(user(["customer"], "customer-2"), file({ ownerId: "customer-1" })),
      false
    );
  });

  it("may not open internal production files, even if they own the order", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-1"),
        file({ ownerId: "customer-1", category: "production_file" })
      ),
      false
    );
  });

  it("may open their own transfer receipt", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-1"),
        file({ ownerId: "customer-1", category: "transfer_receipt" })
      ),
      true
    );
  });

  it("may not open their own file once it is deleted", async () => {
    assert.equal(
      await can(
        user(["customer"], "customer-1"),
        file({ ownerId: "customer-1", deletionStatus: "deleted" })
      ),
      false
    );
  });
});

describe("Secretary", () => {
  it("may open any customer upload, with or without an order", async () => {
    const secretary = user(["secretary"], "sec-1");
    assert.equal(await can(secretary, file({ ownerId: "customer-1", orderId: null })), true);
    assert.equal(await can(secretary, file({ ownerId: "customer-9", orderId: "order-1" })), true);
  });

  it("may open any customer's transfer receipt", async () => {
    assert.equal(
      await can(user(["secretary"]), file({ category: "transfer_receipt", ownerId: "customer-7" })),
      true
    );
  });

  it("may not open other categories until the rules say so", async () => {
    for (const category of [
      "design",
      "proof",
      "approved_proof",
      "production_file",
      "completed_job_file",
      "chat_attachment",
      "saved_artwork",
    ]) {
      assert.equal(await can(user(["secretary"]), file({ category })), false, category);
    }
  });
});

describe("Designer", () => {
  const designer = user(["designer"], "des-1");
  const checker = assignedTo([{ userId: "des-1", orderId: "order-1", role: "designer" }]);

  it("may open uploads, designs and proofs for an assigned order", async () => {
    for (const category of ["customer_upload", "design", "proof"]) {
      assert.equal(
        await can(designer, file({ category, orderId: "order-1" }), { isAssigned: checker }),
        true,
        category
      );
    }
  });

  it("may not open files for an order they are not assigned to", async () => {
    assert.equal(
      await can(designer, file({ orderId: "order-2" }), { isAssigned: checker }),
      false
    );
  });

  it("may not open a file that has no order", async () => {
    assert.equal(await can(designer, file({ orderId: null }), { isAssigned: checker }), false);
  });

  it("may not open approved proofs, production files or receipts, even when assigned", async () => {
    for (const category of ["approved_proof", "production_file", "transfer_receipt", "completed_job_file"]) {
      assert.equal(
        await can(designer, file({ category, orderId: "order-1" }), { isAssigned: checker }),
        false,
        category
      );
    }
  });
});

describe("Production operator", () => {
  const operator = user(["operator"], "op-1");
  const checker = assignedTo([{ userId: "op-1", orderId: "order-1", role: "operator" }]);

  it("may open the locked approved proof for an assigned order", async () => {
    assert.equal(
      await can(
        operator,
        file({ category: "approved_proof", orderId: "order-1", isApproved: true, isLocked: true }),
        { isAssigned: checker }
      ),
      true
    );
  });

  it("may not open a proof that is unapproved or not locked", async () => {
    assert.equal(
      await can(operator, file({ category: "approved_proof", orderId: "order-1", isApproved: true, isLocked: false }), { isAssigned: checker }),
      false
    );
    assert.equal(
      await can(operator, file({ category: "approved_proof", orderId: "order-1", isApproved: false, isLocked: false }), { isAssigned: checker }),
      false
    );
  });

  it("may open a production file for an assigned order", async () => {
    assert.equal(
      await can(operator, file({ category: "production_file", orderId: "order-1" }), { isAssigned: checker }),
      true
    );
  });

  it("may not open customer uploads or transfer receipts", async () => {
    for (const category of ["customer_upload", "transfer_receipt", "design", "proof"]) {
      assert.equal(
        await can(operator, file({ category, orderId: "order-1" }), { isAssigned: checker }),
        false,
        category
      );
    }
  });

  it("may not open files for an order they are not assigned to", async () => {
    assert.equal(
      await can(operator, file({ category: "production_file", orderId: "order-2" }), { isAssigned: checker }),
      false
    );
  });
});

describe("Rider", () => {
  it("may not open any file, including receipts and uploads", async () => {
    const rider = user(["rider"], "rid-1");
    const everyone = async () => true; // even if a lookup said yes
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
      assert.equal(await can(rider, file({ category, orderId: "order-1" }), { isAssigned: everyone }), false, category);
    }
  });
});

describe("combined roles", () => {
  it("a Designer who is also an Operator gets both sets of access", async () => {
    const both = user(["designer", "operator"], "staff-1");
    const checker = assignedTo([
      { userId: "staff-1", orderId: "order-1", role: "designer" },
      { userId: "staff-1", orderId: "order-1", role: "operator" },
    ]);
    assert.equal(await can(both, file({ category: "design", orderId: "order-1" }), { isAssigned: checker }), true);
    assert.equal(await can(both, file({ category: "production_file", orderId: "order-1" }), { isAssigned: checker }), true);
  });

  it("a Secretary who is also a Designer gets both, but only the Designer part needs an assignment", async () => {
    const both = user(["secretary", "designer"], "staff-2");
    const noOne = assignedTo([]);
    assert.equal(await can(both, file({ category: "transfer_receipt" }), { isAssigned: noOne }), true);
    assert.equal(await can(both, file({ category: "design", orderId: "order-1" }), { isAssigned: noOne }), false);
  });
});

describe("failing safely", () => {
  it("denies access when the assignment lookup fails", async () => {
    const original = console.error;
    console.error = () => {}; // keep the test output clean
    try {
      const broken = async () => {
        throw new Error("database unavailable");
      };
      assert.equal(
        await can(user(["designer"]), file({ category: "design", orderId: "order-1" }), { isAssigned: broken }),
        false
      );
    } finally {
      console.error = original;
    }
  });

  it("denies assignment-based access when no lookup is provided yet", async () => {
    assert.equal(await can(user(["designer"]), file({ category: "design", orderId: "order-1" })), false);
    assert.equal(
      await can(user(["operator"]), file({ category: "production_file", orderId: "order-1" })),
      false
    );
  });

  it("denies a user who has no roles", async () => {
    assert.equal(await can(user([]), file()), false);
    assert.equal(await can({ id: "x", businessId: BUSINESS }, file()), false);
  });
});