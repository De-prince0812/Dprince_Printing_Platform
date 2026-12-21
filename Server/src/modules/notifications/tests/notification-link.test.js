import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import Notification from "../models/notification.model.js";
import { createNotification } from "../notification.service.js";
import { NOTIFICATION_TYPES } from "../notificationTypes.js";
import {
  connectTestDatabase,
  buildIndexes,
  dropTestDatabase,
} from "../../../tests/database-for-tests.js";
import { newId } from "../../../tests/order-test-data.js";

before(async () => {
  await connectTestDatabase();
  await buildIndexes(Notification);
});
after(async () => {
  await dropTestDatabase();
});

const base = () => ({
  userId: newId(),
  businessId: newId(),
  type: NOTIFICATION_TYPES.ORDER_RECEIVED,
  title: "Title",
  message: "Message",
});

test("a notification can carry an internal link, and the link is optional", async () => {
  const withLink = await createNotification({ ...base(), link: "/orders/abc123" });
  assert.equal(withLink.link, "/orders/abc123");

  const without = await createNotification(base());
  assert.equal(without.link, null);

  const stored = await Notification.findById(withLink._id).lean();
  assert.equal(stored.link, "/orders/abc123");
});

test("links that leave the site or look odd are refused", async () => {
  const bad = [
    "https://evil.site",
    "//evil.site",
    "javascript:alert(1)",
    "orders/123",
    "/has a space",
    "/back\\slash",
  ];
  for (const link of bad) {
    await assert.rejects(
      createNotification({ ...base(), link }),
      { name: "ValidationError" },
      `should refuse ${link}`
    );
  }
});

test("a very long link is refused", async () => {
  await assert.rejects(
    createNotification({ ...base(), link: `/${"a".repeat(200)}` }),
    { name: "ValidationError" }
  );
});