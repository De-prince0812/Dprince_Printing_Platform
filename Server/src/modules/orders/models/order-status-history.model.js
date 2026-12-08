import mongoose from "mongoose";

import { ORDER_STATUS_VALUES } from "../order.constants.js";

const { Schema } = mongoose;

// One row per status change. Rows are only ever ADDED: no update,
// no delete (same idea as the audit log). Every field is immutable.
const orderStatusHistorySchema = new Schema(
  {
    businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true, immutable: true, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, immutable: true, index: true },

    // null when the order was recorded already complete (walk-in orders).
    fromStatus: { type: String, enum: ORDER_STATUS_VALUES, default: null, immutable: true },
    toStatus: { type: String, enum: ORDER_STATUS_VALUES, required: true, immutable: true },

    actorType: { type: String, enum: ["user", "system"], default: "user", immutable: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
    // The roles the person held AT THE TIME of the change.
    actorRoles: { type: [String], default: [], immutable: true },

    reason: { type: String, trim: true, maxlength: 500, default: "", immutable: true },

    createdAt: { type: Date, default: Date.now, immutable: true },
  },
  { timestamps: false }
);

// Newest-first listing for one order.
orderStatusHistorySchema.index({ orderId: 1, createdAt: -1 });

// ---- Append-only protection ----
const REFUSED_QUERY_OPERATIONS = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "findOneAndReplace",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
];

for (const operation of REFUSED_QUERY_OPERATIONS) {
  orderStatusHistorySchema.pre(operation, { document: false, query: true }, async function refuse() {
    throw new Error("Order status history is append-only.");
  });
}

for (const operation of ["updateOne", "deleteOne"]) {
  orderStatusHistorySchema.pre(operation, { document: true, query: false }, async function refuse() {
    throw new Error("Order status history is append-only.");
  });
}

// A row may be saved once (when created) and never again.
orderStatusHistorySchema.pre("save", async function refuseResave() {
  if (!this.isNew) throw new Error("Order status history is append-only.");
});

// Third argument = the collection name agreed in the blueprint.
const OrderStatusHistory =
  mongoose.models.OrderStatusHistory ||
  mongoose.model("OrderStatusHistory", orderStatusHistorySchema, "statusHistory");

export default OrderStatusHistory;