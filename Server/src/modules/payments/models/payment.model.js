import mongoose from "mongoose";
import { protect } from "../../quotations/models/append-only.js";

export const PAYMENT_STATUSES = Object.freeze({
  PENDING: "PENDING_VERIFICATION",
  VERIFIED: "VERIFIED",
  REJECTED: "REJECTED",
});

// What was submitted can never change.
const fixed = (type, extra = {}) => ({ type, required: true, immutable: true, ...extra });
const id = (ref, extra) => fixed(mongoose.Schema.Types.ObjectId, { ref, ...extra });

const schema = new mongoose.Schema(
  {
    businessId: id("Business"),
    orderId: id("Order"),
    reference: fixed(String),
    quotationId: id("Quotation"),
    quotationReference: fixed(String),
    quotationVersion: fixed(Number),
    customerId: id("User", { required: false, default: null }),
    customerName: fixed(String),
    amount: fixed(Number, { min: 1 }), // kobo
    senderBank: fixed(String),
    senderName: fixed(String),
    senderAccountNumber: fixed(String),
    transactionReference: fixed(String),
    transactionKey: fixed(String),
    transferDate: fixed(Date),
    receivingAccount: fixed(new mongoose.Schema({ bankName: String, accountName: String, accountNumber: String }, { _id: false })),
    receiptFileId: id("File"),
    submittedBy: id("User"),
    nameMatches: fixed(Boolean),
    status: { type: String, enum: Object.values(PAYMENT_STATUSES), default: PAYMENT_STATUSES.PENDING },
    // false once rejected, so a corrected record may reuse the bank reference.
    holdsReference: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: "submittedAt", updatedAt: true }, optimisticConcurrency: true }
);

schema.index({ businessId: 1, reference: 1 }, { unique: true });
schema.index({ businessId: 1, transactionKey: 1 }, { unique: true, partialFilterExpression: { holdsReference: true } });
schema.index({ orderId: 1, submittedAt: 1 });
protect(schema, { allowSave: true });

export default mongoose.models.Payment || mongoose.model("Payment", schema);
