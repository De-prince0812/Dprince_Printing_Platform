import mongoose from "mongoose";
import Order from "../models/order.model.js";
import Service from "../../serviceCatalogue/models/service.model.js";
import User from "../../users/models/user.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { runInTransaction } from "../../../utils/transaction.js";
import {
  ORDER_STATUSES as S,
  ORDER_LIMITS,
  ORDER_FULFILLMENT_METHODS,
  MAX_DRAFTS_PER_CUSTOMER,
} from "../order.constants.js";
import { OrderDraftError } from "../order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../order-permissions.js";
import { canManageDraft } from "../order-access.js";
import { findFileProblems } from "./order-submission.service.js";

// Drafts belong to registered customers only (D114). Everything a
// client sends is read through the helpers below; nothing else
// (status, order number, owner, business...) is ever copied.

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (obj, key) => Object.hasOwn(obj, key);
const text = (v) => (typeof v === "string" ? v : "");
const notFound = () => new OrderDraftError("Order not found.", "ORDER_NOT_FOUND", 404);

export const assertCustomerActor = (actor) => {
  if (!looksLikeObjectId(actor?.id) || !looksLikeObjectId(actor?.businessId)) {
    throw new OrderDraftError("Please sign in to manage your drafts.", "AUTHENTICATION_REQUIRED", 401);
  }
  if (!normalizeRoles(actor.roles).includes("customer")) {
    throw new OrderDraftError("Only customers can manage order drafts.", "ORDER_DRAFT_FORBIDDEN", 403);
  }
};

// ---------- reading the request ----------

const readItems = (raw, problems) => {
  if (!Array.isArray(raw)) {
    problems.push({ field: "items", message: "Items must be a list." });
    return [];
  }
  if (raw.length > ORDER_LIMITS.MAX_ITEMS) {
    problems.push({ field: "items", message: `An order can have at most ${ORDER_LIMITS.MAX_ITEMS} items.` });
    return [];
  }

  return raw.map((entry, index) => {
    const where = `items.${index}`;
    const item = isPlainObject(entry) ? entry : {};

    // Quantity may be empty in a draft; if given it must be valid.
    let quantity = null;
    if (item.quantity !== undefined && item.quantity !== null && item.quantity !== "") {
      quantity = item.quantity;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > ORDER_LIMITS.MAX_QUANTITY) {
        problems.push({
          field: `${where}.quantity`,
          message: `Quantity must be a whole number from 1 to ${ORDER_LIMITS.MAX_QUANTITY}.`,
        });
      }
    }

    // Specifications: fully blank rows are dropped; half-filled ones are errors.
    const specifications = [];
    const rawSpecs = Array.isArray(item.specifications) ? item.specifications : [];
    rawSpecs.forEach((spec, specIndex) => {
      const key = text(spec?.key).trim();
      const value = text(spec?.value).trim();
      if (!key && !value) return;
      if (
        !key || !value ||
        key.length > ORDER_LIMITS.SPEC_KEY_MAX ||
        value.length > ORDER_LIMITS.SPEC_VALUE_MAX
      ) {
        problems.push({
          field: `${where}.specifications.${specIndex}`,
          message: `Each specification needs a name (up to ${ORDER_LIMITS.SPEC_KEY_MAX} characters) and a value (up to ${ORDER_LIMITS.SPEC_VALUE_MAX}).`,
        });
        return;
      }
      specifications.push({ key, value });
    });
    if (specifications.length > ORDER_LIMITS.MAX_SPECIFICATIONS) {
      problems.push({
        field: `${where}.specifications`,
        message: `An item can have at most ${ORDER_LIMITS.MAX_SPECIFICATIONS} specifications.`,
      });
    }

    // Files: ids only (the real checks happen in findFileProblems).
    const rawFiles = Array.isArray(item.files) ? item.files.map(String) : [];
    if (rawFiles.some((id) => !looksLikeObjectId(id))) {
      problems.push({ field: `${where}.files`, message: "A file id is not valid." });
    }
    const files = [...new Set(rawFiles.filter(looksLikeObjectId))];
    if (files.length > ORDER_LIMITS.MAX_FILES_PER_ITEM) {
      problems.push({
        field: `${where}.files`,
        message: `An item can have at most ${ORDER_LIMITS.MAX_FILES_PER_ITEM} files.`,
      });
    }

    // Optional link to the catalogue.
    let serviceId = null;
    if (item.serviceId !== undefined && item.serviceId !== null && item.serviceId !== "") {
      if (looksLikeObjectId(item.serviceId)) serviceId = String(item.serviceId);
      else problems.push({ field: `${where}.serviceId`, message: "That service is not valid." });
    }

    return {
      name: text(item.name).trim(),
      description: text(item.description).trim(),
      quantity,
      specifications,
      files,
      serviceId,
      serviceNameSnapshot: "",
    };
  });
};

// Link each item to an ACTIVE service of this business and copy its name.
// Missing, inactive and other-business services all give the same answer.
export const resolveServices = async (businessId, items, problems) => {
  const ids = [...new Set(items.map((i) => i.serviceId).filter(Boolean))];
  if (ids.length === 0) return;

  const services = await Service.find({ _id: { $in: ids }, businessId, isActive: true })
    .select("name")
    .lean();
  const byId = new Map(services.map((s) => [String(s._id), s]));

  items.forEach((item, index) => {
    if (!item.serviceId) return;
    const service = byId.get(item.serviceId);
    if (!service) {
      problems.push({ field: `items.${index}.serviceId`, message: "That service is not available." });
      return;
    }
    item.serviceNameSnapshot = service.name;
    if (!item.name) item.name = service.name; // RECOMMENDATION: default the name
  });
};

const addressSnapshot = (a) => ({
  label: text(a.label).trim(),
  street: text(a.street).trim(),
  landmark: text(a.landmark).trim(),
  city: text(a.city).trim(),
  state: text(a.state).trim(),
});

// A saved address (by id, from THIS customer's own list) or typed in.
// Either way the order gets a SNAPSHOT copy.
const readAddress = async (actor, input, problems) => {
  if (has(input, "savedAddressId") && input.savedAddressId) {
    if (!looksLikeObjectId(input.savedAddressId)) {
      problems.push({ field: "savedAddressId", message: "That saved address is not valid." });
      return null;
    }
    const user = await User.findOne({ _id: actor.id, businessId: actor.businessId })
      .select("savedAddresses")
      .lean();
    const saved = (user?.savedAddresses ?? []).find(
      (a) => String(a._id) === String(input.savedAddressId)
    );
    if (!saved) {
      problems.push({ field: "savedAddressId", message: "That saved address was not found." });
      return null;
    }
    return addressSnapshot(saved);
  }
  return isPlainObject(input.deliveryAddress) ? addressSnapshot(input.deliveryAddress) : null;
};

// Returns ONLY the fields the client actually sent, cleaned.
const buildDraftFields = async ({ actor, input }) => {
  if (!isPlainObject(input)) {
    throw new OrderDraftError("A valid order draft body is required.", "ORDER_DRAFT_BODY_INVALID", 400);
  }
  const problems = [];
  const fields = {};

  for (const key of ["customerName", "customerPhone", "customerEmail", "customerInstructions"]) {
    if (has(input, key)) fields[key] = text(input[key]).trim();
  }

  if (has(input, "fulfillmentMethod")) {
    const method = input.fulfillmentMethod;
    if (method === null || method === "") fields.fulfillmentMethod = null;
    else if (ORDER_FULFILLMENT_METHODS.includes(method)) fields.fulfillmentMethod = method;
    else problems.push({ field: "fulfillmentMethod", message: "Choose pickup or delivery." });
  }

  if (has(input, "items")) {
    const items = readItems(input.items, problems);
    await resolveServices(actor.businessId, items, problems);
    problems.push(
      ...(await findFileProblems(
        { businessId: actor.businessId, customerId: actor.id, items },
        null
      ))
    );
    fields.items = items;
  }

  if (has(input, "savedAddressId") || has(input, "deliveryAddress")) {
    fields.deliveryAddress = await readAddress(actor, input, problems);
  }

  if (problems.length > 0) {
    throw new OrderDraftError("Some draft details are not valid.", "ORDER_DRAFT_INVALID", 400, problems);
  }
  return fields;
};

// Turn database errors into clean draft errors.
export const asDraftError = (error) => {
  if (error?.name === "ValidationError") {
    return new OrderDraftError(
      "Some draft details are not valid.",
      "ORDER_DRAFT_INVALID",
      400,
      Object.entries(error.errors ?? {}).map(([field, e]) => ({ field, message: e.message }))
    );
  }
  if (error?.name === "VersionError") {
    return new OrderDraftError(
      "This draft was changed elsewhere. Reload it and try again.",
      "ORDER_DRAFT_CONFLICT",
      409
    );
  }
  return error;
};

// Enforces the 6-draft limit. Inside the transaction it first WRITES to
// the customer's own user record: two simultaneous requests then collide
// there, one retries, and the retry sees the right count.
export const assertDraftCapacity = async (actor, session) => {
  const locked = await User.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(String(actor.id)) },
    { $inc: { draftLockCounter: 1 } },
    { session }
  );
  if (locked.matchedCount !== 1) throw notFound();

  const drafts = await Order.countDocuments({
    businessId: actor.businessId,
    customerType: "registered",
    customerId: actor.id,
    status: S.DRAFT,
  }).session(session);

  if (drafts >= MAX_DRAFTS_PER_CUSTOMER) {
    throw new OrderDraftError(
      `You can keep up to ${MAX_DRAFTS_PER_CUSTOMER} drafts. Submit or delete one first.`,
      "DRAFT_LIMIT_REACHED",
      409
    );
  }
};

// Loads the customer's OWN draft. Not yours / not found: 404.
// Yours but already submitted: 409.
const loadOwnDraft = async (orderId, actor, session) => {
  if (!looksLikeObjectId(orderId)) throw notFound();

  let query = Order.findOne({ _id: orderId, businessId: actor.businessId });
  if (session) query = query.session(session);
  const order = await query;

  if (!order || !canManageDraft(order, actor)) throw notFound();
  if (order.status !== S.DRAFT) {
    throw new OrderDraftError(
      "Only an unsubmitted draft can be changed or deleted.",
      "ORDER_NOT_EDITABLE",
      409
    );
  }
  return order;
};

// ---------- the three actions ----------

export const createOrderDraft = async ({ actor, input = {} } = {}) => {
  assertCustomerActor(actor);
  const fields = await buildDraftFields({ actor, input });

  const data = {
    ...fields,
    // Contact details default from the customer's profile.
    customerName: fields.customerName ?? text(actor.name).trim(),
    customerPhone: fields.customerPhone ?? text(actor.phone).trim(),
    customerEmail: fields.customerEmail ?? text(actor.email).trim(),
    businessId: actor.businessId,
    createdBy: actor.id,
    customerId: actor.id,
    customerType: "registered",
    status: S.DRAFT,
  };
  if (data.fulfillmentMethod === "pickup") data.deliveryAddress = null;

  try {
    return await runInTransaction(async (session) => {

      await assertDraftCapacity(actor, session);
      
      const [order] = await Order.create([data], { session });
      await recordAudit({
        actor,
        businessId: order.businessId,
        action: AUDIT_ACTIONS.ORDER_DRAFT_CREATED,
        targetType: "Order",
        targetId: order._id,
        changes: { status: S.DRAFT, itemCount: order.items.length },
        reason: "Customer created an order draft",
        session,
      });
      return order;
    });
  } catch (error) {
    throw asDraftError(error);
  }
};

export const updateOrderDraft = async ({ actor, orderId, input } = {}) => {
  assertCustomerActor(actor);
  await loadOwnDraft(orderId, actor); // 404 / 409 BEFORE judging the input

  const fields = await buildDraftFields({ actor, input });
  if (Object.keys(fields).length === 0) {
    throw new OrderDraftError("Send at least one field to change.", "EMPTY_DRAFT_UPDATE", 400);
  }

  try {
    return await runInTransaction(async (session) => {
      // Re-read inside the transaction.
      const order = await loadOwnDraft(orderId, actor, session);
      const itemCountBefore = order.items.length;

      for (const [field, value] of Object.entries(fields)) order.set(field, value);
      // A pickup order never keeps a delivery address.
      if (order.fulfillmentMethod === "pickup") order.set("deliveryAddress", null);

      await order.save({ session });
      await recordAudit({
        actor,
        businessId: order.businessId,
        action: AUDIT_ACTIONS.ORDER_DRAFT_UPDATED,
        targetType: "Order",
        targetId: order._id,
        // Field NAMES only: never the address text.
        changes: {
          updatedFields: Object.keys(fields),
          itemCount: { from: itemCountBefore, to: order.items.length },
        },
        reason: "Customer updated an order draft",
        session,
      });
      return order;
    });
  } catch (error) {
    throw asDraftError(error);
  }
};

// Drafts only (the model refuses to delete anything else).
export const deleteOrderDraft = async ({ actor, orderId } = {}) => {
  assertCustomerActor(actor);

  try {
    return await runInTransaction(async (session) => {
      const order = await loadOwnDraft(orderId, actor, session);

      const result = await Order.deleteOne({ _id: order._id }, { session });
      if (result.deletedCount !== 1) {
        throw new OrderDraftError(
          "This draft was changed elsewhere. Reload it and try again.",
          "ORDER_DRAFT_CONFLICT",
          409
        );
      }

      await recordAudit({
        actor,
        businessId: order.businessId,
        action: AUDIT_ACTIONS.ORDER_DRAFT_DELETED,
        targetType: "Order",
        targetId: order._id,
        changes: { itemCount: order.items.length },
        reason: "Customer deleted an order draft",
        session,
      });
      return { deleted: true };
    });
  } catch (error) {
    throw asDraftError(error);
  }
};