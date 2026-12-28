import mongoose from "mongoose";

const ref = (name, required = true) => ({ type: mongoose.Schema.Types.ObjectId, ref: name, required, default: null });

// The permanent evidence of one decision on one exact proof. Append-only.
const schema = new mongoose.Schema(
  {
    businessId: ref("Business"),
    orderId: ref("Order"),
    proofFileId: ref("File"),
    proofVersion: { type: Number, required: true },
    decision: { type: String, enum: ["approved", "changes_requested"], required: true },
    method: { type: String, enum: ["online", "in_person"], required: true },
    customerId: ref("User", false), // empty for walk-ins
    customerName: { type: String, required: true },
    reason: { type: String, default: "" },
    recordedBy: ref("User"), // who typed it in; for walk-ins, NOT who approved
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

schema.index({ proofFileId: 1 }, { unique: true }); // one decision per proof

const refuse = () => { throw new Error("Approval records cannot be changed or deleted."); };
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete"]) {
  schema.pre(op, { document: false, query: true }, async function () { refuse(); });
}
schema.pre("save", async function () { if (!this.isNew) refuse(); });

export default mongoose.models.ProofApproval || mongoose.model("ProofApproval", schema);
