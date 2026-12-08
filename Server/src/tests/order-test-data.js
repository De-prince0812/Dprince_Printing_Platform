import mongoose from "mongoose";

import User from "../modules/users/models/user.model.js";
import Order from "../modules/orders/models/order.model.js";
import File from "../modules/files/models/file.model.js";
import { formatOrderNumber } from "../modules/orders/order-number-format.js";

export const newId = () => new mongoose.Types.ObjectId();

// What the controllers pass to services (shape of req.user).
export const actorOf = ({ businessId, roles, id = newId() }) => ({ id, roles, businessId });

// A real user record (raw insert: skips the User model's own rules).
export const insertUser = async ({ businessId, roles, isActive = true, name = "Test User" }) => {
  const _id = newId();
  await User.collection.insertOne({
    _id,
    businessId,
    roles,
    isActive,
    name,
        name,
    email: `${_id}@example.test`,
    // The users collection has a UNIQUE index on phone, so every test
    // user needs its own value (a repeated empty one counts as a duplicate).
    phone: `test-${_id}`,
  });
  return { id: _id, name, roles, businessId };
};

export const makeDraft = ({ businessId, customerId = newId(), files = [], items, changes = {} } = {}) =>
  Order.create({
    businessId,
    customerId,
    createdBy: customerId,
    customerType: "registered",
    customerName: "Ada Obi",
    customerPhone: "08012345678",
    items: items ?? [{ name: "Business cards", quantity: 100, files }],
    fulfillmentMethod: "pickup",
    ...changes,
  });

// Sequences start high so they never clash with numbers the services issue.
let sequence = 500000;
export const makeSubmitted = ({ businessId, status = "Requested", customerId = newId(), changes = {} } = {}) => {
  sequence += 1;
  return Order.create({
    businessId,
    customerId,
    createdBy: customerId,
    customerType: "registered",
    customerName: "Ada Obi",
    customerPhone: "08012345678",
    items: [{ name: "Business cards", quantity: 100 }],
    fulfillmentMethod: "pickup",
    status,
    orderYear: 2026,
    orderSequence: sequence,
    orderNumber: formatOrderNumber(2026, sequence),
    submittedAt: new Date(),
    ...changes,
  });
};

export const makeFile = ({ businessId, ownerId, category = "customer_upload", orderId = null }) =>
  File.create({
    businessId,
    ownerId,
    uploadedBy: ownerId,
    orderId,
    category,
    originalFilename: "logo.png",
    fileFormat: "png",
    mimeType: "image/png",
    sizeBytes: 1000,
    storagePublicId: `test/${newId()}`,
    resourceType: "image",
  });