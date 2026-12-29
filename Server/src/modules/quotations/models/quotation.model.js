import mongoose from "mongoose";
import { protect } from "./append-only.js";
import { QUOTATION_STATUSES } from "../quotation.constants.js";

const id = (ref) => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true, immutable: true });

// One per order: points at the current version. History lives in the other two models.
const schema = new mongoose.Schema(
  {
    businessId: id("Business"),
    orderId: id("Order"),
    reference: { type: String, required: true, immutable: true },
    currentVersion: { type: Number, required: true, min: 1 },
    status: { type: String, enum: QUOTATION_STATUSES, required: true, default: "pending" },
    receiptSubmittedAt: { type: Date, default: null }, // once set, no more revisions
  },
  { timestamps: true, optimisticConcurrency: true } // a stale save is refused
);

schema.index({ orderId: 1 }, { unique: true });
schema.index({ businessId: 1, reference: 1 }, { unique: true });
protect(schema, { allowSave: true });

export default mongoose.models.Quotation || mongoose.model("Quotation", schema);
