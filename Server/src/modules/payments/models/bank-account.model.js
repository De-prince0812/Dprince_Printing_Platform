import mongoose from "mongoose";

const text = (max) => ({ type: String, required: true, trim: true, maxlength: max });

// DPrince's receiving accounts. Accounts are switched off, never deleted.
const schema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: "Business", required: true, immutable: true },
    bankName: text(80),
    accountName: text(120),
    accountNumber: { type: String, required: true, match: /^\d{10}$/ },
    isActive: { type: Boolean, default: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

schema.index({ businessId: 1, accountNumber: 1, bankName: 1 }, { unique: true });

export default mongoose.models.BankAccount || mongoose.model("BankAccount", schema);
