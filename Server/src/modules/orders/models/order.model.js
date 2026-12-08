import mongoose from "mongoose";

import {
  ORDER_CUSTOMER_TYPES,
  ORDER_FULFILLMENT_METHODS,
  ORDER_STATUS_VALUES,
  ORDER_STATUSES,
  ORDER_LIMITS,
} from "../order.constants.js";
import { formatOrderNumber } from "../order-number-format.js";

const { Schema } = mongoose;

// Reusable "at most N entries" check for lists.
const maxCount = (max, label) => ({
  validator: (value) => !Array.isArray(value) || value.length <= max,
  message: `${label} cannot have more than ${max} entries.`,
});

// Delivery address SNAPSHOT: changing a customer's saved address later
// must never change the address on an existing order.
const deliveryAddressSchema = new Schema(
  {
    label: { type: String, trim: true, maxlength: 60, default: "" },
    street: { type: String, trim: true, maxlength: 200, default: "" },
    landmark: { type: String, trim: true, maxlength: 200, default: "" },
    city: { type: String, trim: true, maxlength: 100, default: "" },
    state: { type: String, trim: true, maxlength: 100, default: "" },
    country: { type: String, trim: true, default: "Nigeria" },
  },
  { _id: false }
);

// A specification is a simple text pair, e.g. { key: "Paper", value: "350gsm" }.
// (This replaces the old free-form "anything goes" object.)
const specificationSchema = new Schema(
  {
    // Both are required: a blank name or value is never stored.
    key: { type: String, trim: true, required: true, maxlength: ORDER_LIMITS.SPEC_KEY_MAX },
    value: { type: String, trim: true, required: true, maxlength: ORDER_LIMITS.SPEC_VALUE_MAX },
  },
  { _id: false }
);

// One line of the order. Each item automatically gets its own _id.
const orderItemSchema = new Schema(
  {
    name: { type: String, trim: true, maxlength: 150, default: "" },

    // Optional link to the service catalogue, plus a name snapshot so
    // renaming the service later does not rewrite old orders.
    serviceId: { type: Schema.Types.ObjectId, ref: "Service", default: null },
    serviceNameSnapshot: { type: String, trim: true, maxlength: 150, default: "" },

    description: { type: String, trim: true, maxlength: 2000, default: "" },

    // Drafts may leave this empty; getSubmissionProblems() insists on it later.
    quantity: { type: Number, min: 1, max: ORDER_LIMITS.MAX_QUANTITY, default: null },

    specifications: {
      type: [specificationSchema],
      default: [],
      validate: maxCount(ORDER_LIMITS.MAX_SPECIFICATIONS, "An item's specifications"),
    },

    // References to File records, never file contents.
    files: {
      type: [{ type: Schema.Types.ObjectId, ref: "File" }],
      default: [],
      validate: maxCount(ORDER_LIMITS.MAX_FILES_PER_ITEM, "An item's files"),
    },
  },
  { timestamps: false }
);

const orderSchema = new Schema(
  {
    businessId: {
      type: Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      immutable: true,
    },

    // Who entered this order: the customer (own draft) or the staff
    // member who recorded a walk-in order.
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
      index: true,
    },

    // Assigned TOGETHER when a draft is submitted (or when a walk-in
    // order is recorded). All null while the order is a draft.
    orderNumber: { type: String, trim: true, default: null },
    orderYear: { type: Number, default: null },
    orderSequence: { type: Number, default: null },
    submittedAt: { type: Date, default: null },

    customerType: {
      type: String,
      enum: ORDER_CUSTOMER_TYPES,
      required: true,
      default: "registered",
      immutable: true,
    },

    // Empty for walk-in customers.
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },

    // Contact snapshots (also how walk-in orders carry their contact).
    customerName: { type: String, trim: true, maxlength: 150, default: "" },
    customerPhone: { type: String, trim: true, maxlength: 30, default: "" },
    customerEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },

    customerInstructions: {
      type: String,
      trim: true,
      maxlength: ORDER_LIMITS.INSTRUCTIONS_MAX,
      default: "",
    },

    items: {
      type: [orderItemSchema],
      default: [],
      validate: maxCount(ORDER_LIMITS.MAX_ITEMS, "An order's items"),
    },

    fulfillmentMethod: { type: String, enum: ORDER_FULFILLMENT_METHODS, default: null },
    deliveryAddress: { type: deliveryAddressSchema, default: null },

    // ONE status field. The history of changes lives in its own
    // collection (OrderStatusHistory), not inside the order.
    status: {
      type: String,
      enum: ORDER_STATUS_VALUES,
      default: ORDER_STATUSES.DRAFT,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
    // Saving a stale copy of an order is detected and refused.
    optimisticConcurrency: true,
  }
);

// ---------------------------------------------------------------
// Consistency rules checked on every save.
// (Whether the CONTENT is complete enough to submit is checked by
// getSubmissionProblems() in the services, not here, so a saved
// order is never re-judged by later rule changes.)
// ---------------------------------------------------------------
orderSchema.pre("validate", function checkOrderConsistency() {
  const numberParts = [
    this.orderNumber,
    this.orderYear,
    this.orderSequence,
    this.submittedAt,
  ];
  const hasAnyNumberPart = numberParts.some((part) => part != null);
  const hasAllNumberParts = numberParts.every((part) => part != null);

  if (this.status === ORDER_STATUSES.DRAFT) {
    if (hasAnyNumberPart) {
      this.invalidate("orderNumber", "A draft cannot have an order number or submission date.");
    }
    // Drafts belong to registered customers only (decision D114).
    if (this.customerType !== "registered") {
      this.invalidate("customerType", "Only registered customers can have drafts.");
    }
    if (!this.customerId) {
      this.invalidate("customerId", "A draft must belong to a customer account.");
    } else if (this.createdBy && String(this.createdBy) !== String(this.customerId)) {
      this.invalidate("createdBy", "A draft must be created by its own customer.");
    }
    return;
  }

  // Every non-draft order must carry all four number parts.
  if (!hasAllNumberParts) {
    this.invalidate(
      "orderNumber",
      "A submitted order needs its order number, year, sequence and submission date."
    );
  } else if (
    !Number.isInteger(this.orderYear) ||
    !Number.isInteger(this.orderSequence) ||
    this.orderSequence < 1 ||
    this.orderNumber !== formatOrderNumber(this.orderYear, this.orderSequence)
  ) {
    this.invalidate("orderNumber", "The order number does not match its year and sequence.");
  }

  if (this.customerType === "registered" && !this.customerId) {
    this.invalidate("customerId", "A registered-customer order must reference a customer account.");
  }
  if (this.customerType === "walk_in" && this.customerId) {
    this.invalidate("customerId", "A walk-in order must not be linked to an account.");
  }
});

// ---------------------------------------------------------------
// Protection 1: saving a loaded order.
// The four number parts may be given exactly once (draft -> submitted)
// and never changed or removed afterwards.
// ---------------------------------------------------------------
const NUMBER_FIELDS = ["orderNumber", "orderYear", "orderSequence", "submittedAt"];

orderSchema.pre("save", async function protectSubmittedOrderDetails() {
  if (this.isNew) return;
  if (!NUMBER_FIELDS.some((field) => this.isModified(field))) return;

  const lookup = this.constructor
    .findById(this._id)
    .select(NUMBER_FIELDS.join(" "))
    .lean();
  const session = this.$session();
  if (session) lookup.session(session);

  const stored = await lookup.exec();
  if (!stored) throw new Error("The order no longer exists.");

  if (NUMBER_FIELDS.some((field) => stored[field] != null)) {
    throw new Error("Submitted order details cannot be changed or removed.");
  }
});

// ---------------------------------------------------------------
// Protection 2: direct queries (updateOne, findOneAndUpdate...).
// These skip document hooks, so they get their own guard. The only
// way to change these fields is to load the order and save() it,
// which goes through the checks above and the services.
// ---------------------------------------------------------------
const PROTECTED_FIELDS = [
  "businessId",
  "createdBy",
  "customerType",
  "customerId",
  "orderNumber",
  "orderYear",
  "orderSequence",
  "submittedAt",
  "status",
];

const isProtectedPath = (path) =>
  PROTECTED_FIELDS.some((field) => path === field || path.startsWith(`${field}.`));

// Looks anywhere inside an update (operators, nested paths, pipeline
// stages, $rename targets) for a protected field.
const touchesProtectedField = (value) => {
  if (!value || typeof value !== "object") return false;
  if (value instanceof Date || value instanceof mongoose.Types.ObjectId) return false;
  if (Array.isArray(value)) return value.some(touchesProtectedField);

  for (const [key, inner] of Object.entries(value)) {
    if (isProtectedPath(key)) return true;
    if (
      key === "$rename" &&
      inner &&
      typeof inner === "object" &&
      Object.values(inner).some((target) => typeof target === "string" && isProtectedPath(target))
    ) {
      return true;
    }
    if (touchesProtectedField(inner)) return true;
  }
  return false;
};

for (const operation of ["updateOne", "updateMany", "findOneAndUpdate"]) {
  orderSchema.pre(operation, { document: false, query: true }, async function guardQueryUpdate() {
    if (touchesProtectedField(this.getUpdate())) {
      throw new Error("These order fields cannot be changed directly; use the order services.");
    }
  });
}

// Replacing a whole order, or deleting many at once, is never allowed.
for (const operation of ["replaceOne", "findOneAndReplace", "deleteMany", "findOneAndDelete"]) {
  orderSchema.pre(operation, { document: false, query: true }, async function refuseOperation() {
    throw new Error("This operation on orders is not permitted.");
  });
}

// ---------------------------------------------------------------
// Protection 3: only DRAFTS may ever be deleted.
// Query form: the "status is draft" condition is added to the filter,
// so the check and the delete happen in one atomic step.
// ---------------------------------------------------------------
orderSchema.pre("deleteOne", { document: false, query: true }, async function draftsOnlyQuery() {
  this.setQuery({ $and: [this.getFilter(), { status: ORDER_STATUSES.DRAFT }] });
});

// Document form: refuse at once if the loaded order is not a draft.
orderSchema.pre("deleteOne", { document: true, query: false }, async function draftsOnlyDocument() {
  if (this.status !== ORDER_STATUSES.DRAFT) {
    throw new Error("Only a draft order can be deleted.");
  }
});

// ---------------------------------------------------------------
// Indexes
// ---------------------------------------------------------------
// One order number per business (drafts have none and are skipped).
orderSchema.index(
  { businessId: 1, orderNumber: 1 },
  {
    unique: true,
    name: "unique_business_order_number",
    partialFilterExpression: { orderNumber: { $type: "string" } },
  }
);

// The numeric year/sequence pair must also be unique.
orderSchema.index(
  { businessId: 1, orderYear: 1, orderSequence: 1 },
  {
    unique: true,
    name: "unique_business_order_year_sequence",
    partialFilterExpression: {
      orderYear: { $type: "number" },
      orderSequence: { $type: "number" },
    },
  }
);

// Customer order history and staff queues.
orderSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });
orderSchema.index({ businessId: 1, status: 1, createdAt: -1 });

const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);

export default Order;