
import mongoose from "mongoose";

import {
  ORDER_CUSTOMER_TYPES,
  ORDER_FULFILLMENT_METHODS,
  ORDER_STATUS_VALUES,
  ORDER_STATUSES,
} from "../order.constants.js";

const { Schema } = mongoose;

// Store the delivery address on the order itself.
// This is a snapshot: changing a customer's saved address later
// must not silently change the address on an existing order.
const deliveryAddressSchema = new Schema(
  {
    label: {
      type: String,
      trim: true,
      maxlength: 60,
      default: "",
    },

    street: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },

    landmark: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },

    city: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    state: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },

    country: {
      type: String,
      trim: true,
      default: "Nigeria",
    },
  },
  {
    // The address is part of the order, not a separate document.
    _id: false,
  }
);

// Each order contains one or more embedded items.
// MongoDB automatically gives each item its own subdocument ID.
const orderItemSchema = new Schema(
  {
    name: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },

    // Optional link to the service catalogue.
    // The snapshot preserves the service name even if the catalogue
    // entry is renamed later.
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      default: null,
    },

    serviceNameSnapshot: {
      type: String,
      trim: true,
      default: "",
      maxlength: 150,
    },

    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    // Quantity is checked more strictly when the order is submitted.
    quantity: {
      type: Number,
      min: 1,
      max: 100000,
      default: null,
    },

    // Specifications can vary by printing service.
    // For example: size, material, colour, finishing and dimensions.
    specifications: {
      type: Schema.Types.Mixed,
      default: {},
    },

    // Store references to File records, never file contents.
    files: [
      {
        type: Schema.Types.ObjectId,
        ref: "File",
      },
    ],
  },
  {
    // Item creation time is not required separately from order history.
    timestamps: false,
  }
);

// Each status change creates a history entry.
// Entries record who changed the status, the previous and new status,
// the reason, and the time of the change.
const statusHistorySchema = new Schema(
  {
    fromStatus: {
      type: String,
      enum: [...ORDER_STATUS_VALUES, null],
      default: null,
      maxlength: 40,
    },

    toStatus: {
      type: String,
      required: true,
      enum: ORDER_STATUS_VALUES,
    },

    // A user actor has an ID. A system actor may have no user ID.
    actorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    actorType: {
      type: String,
      enum: ["user", "system"],
      default: "user",
    },

    // Save the actor's roles at the time of the change.
    actorRoles: {
      type: [String],
      default: [],
    },

    reason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    // Use one consistent timestamp field for every history entry.
    changedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    // History entries do not need their own MongoDB IDs.
    _id: false,
  }
);

// Main Order schema.
const orderSchema = new Schema(
  {
    businessId: {
      type: Schema.Types.ObjectId,
      ref: "Business",
      required: true,

      // An order cannot be moved to another business.
      immutable: true,
    },

    // These three fields are assigned together when a draft is submitted.
    // They remain null while the order is a draft.
    orderNumber: {
      type: String,
      trim: true,
      default: null,
    },

    orderYear: {
      type: Number,
      default: null,
    },

    orderSequence: {
      type: Number,
      default: null,
    },

    // Registered customers have a User reference.
    // Walk-in customers have no customerId.
    customerType: {
      type: String,
      enum: ORDER_CUSTOMER_TYPES,
      required: true,
      default: "registered",
    },

    customerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    // These are contact snapshots stored on the order.
    // They also allow walk-in orders without customer accounts.
    customerName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: "",
    },

    customerPhone: {
      type: String,
      trim: true,
      maxlength: 30,
      default: "",
    },

    customerEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      maxlength: 254,
    },

    // One order can contain several printing items.
    items: {
      type: [orderItemSchema],
      default: [],
    },

    // Each order has one fulfilment method.
    fulfillmentMethod: {
      type: String,
      enum: ORDER_FULFILLMENT_METHODS,
      default: null,
    },

    deliveryAddress: {
      type: deliveryAddressSchema,
      default: null,
    },

    // One status field represents the current workflow position.
    status: {
      type: String,
      enum: ORDER_STATUS_VALUES,
      default: ORDER_STATUSES.DRAFT,
      required: true,
      index: true,
    },

    // The transition service appends entries here.
    // Do not expose this array to customer or staff update forms.
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },

    // Remains null until successful submission.
    submittedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,

    // Mongoose checks the document version during save.
    // This helps prevent concurrent workflow updates from overwriting
    // one another without detecting the conflict.
    optimisticConcurrency: true,
  }
);

// Validate completeness only when an order leaves draft status.
// Customers may save incomplete drafts and finish them later.
orderSchema.pre("validate", function validateSubmittedOrder() {
  if (this.status === ORDER_STATUSES.DRAFT) {
    // A draft must not already have a submitted order number.
    if (
      this.orderNumber ||
      this.orderYear !== null ||
      this.orderSequence !== null ||
      this.submittedAt
    ) {
      this.invalidate(
        "orderNumber",
        "Draft orders cannot have an order number or submission date."
      );
    }

    return;
  }

  // Every submitted order must have all three number fields.
  if (!this.orderNumber || !this.submittedAt) {
    this.invalidate(
      "orderNumber",
      "Submitted orders must have an order number and submission date."
    );
  }

  if (
    !Number.isInteger(this.orderYear) ||
    !Number.isInteger(this.orderSequence) ||
    this.orderSequence < 1
  ) {
    this.invalidate(
      "orderSequence",
      "Submitted orders must have a valid order year and sequence."
    );
  }

  // Every submitted order needs usable customer contact details.
  if (!this.customerName?.trim()) {
    this.invalidate("customerName", "Customer name is required.");
  }

  if (!this.customerPhone?.trim()) {
    this.invalidate("customerPhone", "Customer phone number is required.");
  }

  // A registered customer must be linked to an account.
  if (
    this.customerType === "registered" &&
    !this.customerId
  ) {
    this.invalidate(
      "customerId",
      "A registered-customer order must reference a customer account."
    );
  }

  // A walk-in order must not be linked to a customer account.
  if (
    this.customerType === "walk_in" &&
    this.customerId
  ) {
    this.invalidate(
      "customerId",
      "A walk-in order must not be linked to an account."
    );
  }

  // An order cannot be submitted without at least one item.
  if (!this.items || this.items.length === 0) {
    this.invalidate(
      "items",
      "A submitted order must contain at least one item."
    );
  }

  // Check each embedded item.
  for (const [index, item] of this.items.entries()) {
    if (!item.name?.trim()) {
      this.invalidate(
        `items.${index}.name`,
        "Every order item must have a name."
      );
    }

    if (
      !Number.isInteger(item.quantity) ||
      item.quantity < 1
    ) {
      this.invalidate(
        `items.${index}.quantity`,
        "Every order item must have a whole-number quantity of at least 1."
      );
    }
  }

  // An order must specify pickup or delivery.
  if (!this.fulfillmentMethod) {
    this.invalidate(
      "fulfillmentMethod",
      "Choose pickup or delivery."
    );
  }

  // Delivery requires a complete address snapshot.
  if (this.fulfillmentMethod === "delivery") {
    if (
      !this.deliveryAddress?.street?.trim() ||
      !this.deliveryAddress?.city?.trim() ||
      !this.deliveryAddress?.state?.trim()
    ) {
      this.invalidate(
        "deliveryAddress",
        "A delivery order needs a street, city and state."
      );
    }
  }

  // Pickup orders must not accidentally retain a delivery address.
  if (
    this.fulfillmentMethod === "pickup" &&
    this.deliveryAddress
  ) {
    this.invalidate(
      "deliveryAddress",
      "A pickup order must not contain a delivery address."
    );
  }
});

// Protect an allocated order number and its associated year/sequence.
// A draft may receive a number once. After that, none of the three
// fields may be changed or cleared through a normal document save.
orderSchema.pre("save", async function protectAllocatedOrderNumber() {
  if (this.isNew) {
    return;
  }

  const numberFieldsChanged =
    this.isModified("orderNumber") ||
    this.isModified("orderYear") ||
    this.isModified("orderSequence");

  if (!numberFieldsChanged) {
    return;
  }

  // Read the previously stored number fields before saving.
  const existingOrder = await this.constructor
    .findById(this._id)
    .select("orderNumber orderYear orderSequence")
    .session(this.$session())
    .lean();

  if (!existingOrder) {
    throw new Error("The order no longer exists.");
  }

  // Once a number has been assigned, it is permanent.
  if (
    existingOrder.orderNumber &&
    (
      existingOrder.orderNumber !== this.orderNumber ||
      existingOrder.orderYear !== this.orderYear ||
      existingOrder.orderSequence !== this.orderSequence
    )
  ) {
    throw new Error("An allocated order number cannot be changed or removed.");
  }

  // Do not allow a partially assigned number.
  const numberParts = [
    this.orderNumber,
    this.orderYear,
    this.orderSequence,
  ];

  const assignedParts = numberParts.filter(
    (value) => value !== null && value !== undefined
  ).length;

  if (assignedParts !== 0 && assignedParts !== 3) {
    throw new Error(
      "Order number, year and sequence must be assigned together."
    );
  }
});

// Unique order number per business.
// Drafts have null order numbers and are excluded from this index.
orderSchema.index(
  { businessId: 1, orderNumber: 1 },
  {
    unique: true,
    name: "unique_business_order_number",
    partialFilterExpression: {
      orderNumber: { $type: "string" },
    },
  }
);

// Also protect the numeric year/sequence pair from duplication.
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

// Useful indexes for customer order history and staff order queues.
orderSchema.index({
  businessId: 1,
  customerId: 1,
  createdAt: -1,
});

orderSchema.index({
  businessId: 1,
  status: 1,
  createdAt: -1,
});

// Reuse the model if already registered.
const Order =
  mongoose.models.Order ||
  mongoose.model("Order", orderSchema);

export default Order;
