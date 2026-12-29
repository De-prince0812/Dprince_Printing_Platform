import mongoose from "mongoose";
import { protect } from "./append-only.js";

const id = (ref) => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true });
const amount = { type: Number, required: true, min: 0 };
const sub = (fields) => new mongoose.Schema(fields, { _id: false });

// The exact prices sent to the customer. Never edited.
const schema = new mongoose.Schema(
  {
    businessId: id("Business"),
    orderId: id("Order"),
    quotationId: id("Quotation"),
    version: { type: Number, required: true, min: 1 },
    proofFileId: id("File"),
    proofVersion: { type: Number, required: true },
    items: [sub({ description: { type: String, required: true }, quantity: amount, unitPrice: amount, lineTotal: amount })],
    charges: [sub({ description: { type: String, required: true }, amount })],
    itemsSubtotal: amount,
    chargesTotal: amount,
    discount: sub({ type: { type: String, enum: ["none", "fixed", "percentage"] }, value: amount, amount }),
    delivery: {
      type: sub({ distanceMetres: amount, ratePerKm: amount, calculatedFee: amount, fee: amount, overrideReason: { type: String, default: "" } }),
      default: null,
    },
    grandTotal: amount,
    paymentTerm: { type: String, required: true },
    createdBy: id("User"),
  },
  { timestamps: { createdAt: "sentAt", updatedAt: false } }
);

schema.index({ quotationId: 1, version: 1 }, { unique: true });
protect(schema);

export default mongoose.models.QuotationVersion || mongoose.model("QuotationVersion", schema);
