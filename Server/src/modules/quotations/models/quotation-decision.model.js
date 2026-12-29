import mongoose from "mongoose";
import { protect } from "./append-only.js";

const id = (ref, required = true) => ({ type: mongoose.Schema.Types.ObjectId, ref, required, default: null });

// What happened to one version: accepted, rejected or withdrawn. Never edited.
const schema = new mongoose.Schema(
  {
    businessId: id("Business"),
    orderId: id("Order"),
    quotationId: id("Quotation"),
    version: { type: Number, required: true },
    decision: { type: String, enum: ["accepted", "rejected", "withdrawn"], required: true },
    method: { type: String, enum: ["online", "in_person", "staff"], required: true },
    customerId: id("User", false), // empty for walk-ins
    customerName: { type: String, required: true },
    reason: { type: String, default: "", maxlength: 500 },
    recordedBy: id("User"),
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

schema.index({ quotationId: 1, version: 1 }, { unique: true });
protect(schema);

export default mongoose.models.QuotationDecision || mongoose.model("QuotationDecision", schema);
