import mongoose from "mongoose";

const id = (ref) => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true, immutable: true });

// One person doing one job on one order. endedAt = null means active;
// ended records stay as history.
const schema = new mongoose.Schema(
  {
    businessId: id("Business"),
    orderId: id("Order"),
    staffId: id("User"),
    role: { type: String, enum: ["designer", "operator", "rider"], required: true, immutable: true },
    assignedBy: id("User"),
    endedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// The database itself allows only ONE active person per order and role.
schema.index(
  { orderId: 1, role: 1 },
  { unique: true, partialFilterExpression: { endedAt: { $type: "null" } } }
);
schema.index({ businessId: 1, staffId: 1, endedAt: 1 });

export default mongoose.models.OrderAssignment || mongoose.model("OrderAssignment", schema);
