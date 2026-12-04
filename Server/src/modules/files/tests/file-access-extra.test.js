import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  canAccessFile,
  fileListConditions,
  FILE_ACTIONS,
} from "../services/file-access.service.js";

const BUSINESS = "business-1";
const user = (roles, id = "user-1") => ({ id, roles, businessId: BUSINESS });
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

const CATEGORIES = [
  "customer_upload",
  "design",
  "proof",
  "approved_proof",
  "production_file",
  "completed_job_file",
  "transfer_receipt",
  "chat_attachment",
  "saved_artwork",
];

describe("files approved for deletion", () => {
  it("can still be viewed by the people who could view them", async () => {
    const f = file({ deletionStatus: "approved" });
    assert.equal(await canAccessFile({ user: user(["customer"], "customer-1"), file: f }), true);
    assert.equal(await canAccessFile({ user: user(["secretary"]), file: f }), true);
    assert.equal(await canAccessFile({ user: user(["admin"]), file: f }), true);
  });

  it("can no longer be downloaded by anyone, including the Admin", async () => {
    const f = file({ deletionStatus: "approved" });
    for (const u of [user(["customer"], "customer-1"), user(["secretary"]), user(["admin"])]) {
      assert.equal(
        await canAccessFile({ user: u, file: f, action: FILE_ACTIONS.DOWNLOAD }),
        false
      );
    }
  });

  it("can be downloaded again if deletion was never approved", async () => {
    assert.equal(
      await canAccessFile({
        user: user(["customer"], "customer-1"),
        file: file({ deletionStatus: "eligible" }),
        action: FILE_ACTIONS.DOWNLOAD,
      }),
      true
    );
  });
});

// A tiny evaluator for the simple conditions the service builds.
const matches = (condition, f) =>
  (condition.ownerId === undefined || String(condition.ownerId) === String(f.ownerId)) &&
  (condition.category === undefined || condition.category.$in.includes(f.category));

describe("the list filter and the access rules always agree", () => {
  const users = {
    "the owning customer": user(["customer"], "customer-1"),
    "another customer": user(["customer"], "customer-2"),
    "a Secretary": user(["secretary"], "sec-1"),
    "the Admin": user(["admin"], "admin-1"),
    "a Rider": user(["rider"], "rid-1"),
    "a user with no roles": user([], "nobody"),
  };

  for (const [name, u] of Object.entries(users)) {
    it(`agrees for ${name} on every category and owner`, async () => {
      const conditions = fileListConditions(u);

      for (const category of CATEGORIES) {
        for (const ownerId of ["customer-1", "customer-2"]) {
          const f = file({ category, ownerId });
          const allowed = await canAccessFile({ user: u, file: f, action: FILE_ACTIONS.VIEW });
          const listed = conditions.some((c) => matches(c, f));

          assert.equal(listed, allowed, `${name}: ${category} owned by ${ownerId}`);
        }
      }
    });
  }

  it("lists nothing for designers and operators until assignments exist", () => {
    assert.deepEqual(fileListConditions(user(["designer"])), []);
    assert.deepEqual(fileListConditions(user(["operator"])), []);
    assert.deepEqual(fileListConditions(user(["rider"])), []);
  });
});