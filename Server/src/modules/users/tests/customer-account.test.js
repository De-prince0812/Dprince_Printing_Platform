import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import User from "../models/user.model.js";
import AuditLog from "../../audit/models/auditLog.model.js";
import { createCustomerAccount } from "../services/customer-account.service.js";
import { connectTestDatabase, buildIndexes, dropTestDatabase } from "../../../tests/database-for-tests.js";
import { newId, insertUser } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(AuditLog);
});
after(async () => {
  await dropTestDatabase();
});

const secretary = () => insertUser({ businessId: newId(), roles: ["secretary"] });

test("a Secretary creates a customer who must change the temporary password", async () => {
  const actor = await secretary();
  const { customer, temporaryPassword } = await createCustomerAccount({
    actor,
    input: { name: "Ada Obi", email: "ADA@example.com", phone: "08055500001", roles: ["admin"] },
  });
  const saved = await User.findById(customer.id).select("+password");
  assert.deepEqual([...saved.roles], ["customer"]);
  assert.equal(saved.mustChangePassword, true);
  assert.equal(saved.email, "ada@example.com");
  assert.equal(await saved.comparePassword(temporaryPassword), true);
  const audit = await AuditLog.findOne({ targetId: customer.id }).lean();
  assert.equal(JSON.stringify(audit).includes(temporaryPassword), false);
});

test("other roles cannot create customer accounts", async () => {
  for (const role of ["customer", "designer", "operator", "rider"]) {
    const actor = await insertUser({ businessId: newId(), roles: [role] });
    await assert.rejects(createCustomerAccount({ actor, input: {} }), /Only the Secretary or Admin/);
  }
});

test("bad or duplicate details are refused", async () => {
  const actor = await secretary();
  const input = { name: "Bola Ade", email: "bola@example.com", phone: "08055500002" };
  await assert.rejects(createCustomerAccount({ actor, input: { ...input, email: "no" } }), /valid email/);
  await createCustomerAccount({ actor, input });
  await assert.rejects(createCustomerAccount({ actor, input }), /already in use/);
});
