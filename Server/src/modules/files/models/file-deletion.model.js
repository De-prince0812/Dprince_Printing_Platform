import mongoose from "mongoose";

export const DELETION_STATUSES = ["approved", "deleting", "deleted", "failed"];

// What may change after the approval is recorded: the progress of the
// deletion. Everything else is the permanent approval history.
const MUTABLE_FIELDS = new Set([
  "status",
  "attempts",
  "lastAttemptAt",
  "lastError",
  "deletedAt",
  "updatedAt",
]);

const snapshotSchema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, immutable: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, immutable: true },
    category: { type: String, required: true, immutable: true },
    originalName: { type: String, required: true, immutable: true },
    format: { type: String, immutable: true },
    sizeBytes: { type: Number, immutable: true },
    versionNumber: { type: Number, immutable: true },
    retentionEligibleAt: { type: Date, immutable: true },
    // Needed to retry the Cloudinary deletion even if the file record changes.
    storage: {
      provider: { type: String, immutable: true },
      publicId: { type: String, required: true, immutable: true },
      resourceType: { type: String, required: true, immutable: true },
      deliveryType: { type: String, required: true, immutable: true },
    },
  },
  { _id: false }
);

const fileDeletionSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      immutable: true,
    },
    // One deletion record per file, ever. A retry reuses it.
    fileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "File",
      required: true,
      unique: true,
      immutable: true,
    },
    snapshot: { type: snapshotSchema, required: true, immutable: true },

    // The approval: permanent.
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    approvedByRoles: { type: [String], default: [], immutable: true },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 500,
      immutable: true,
    },
    approvedAt: { type: Date, default: Date.now, immutable: true },

    // Progress: the only part that changes.
    status: { type: String, enum: DELETION_STATUSES, default: "approved" },
    attempts: { type: Number, default: 0, min: 0 },
    lastAttemptAt: { type: Date },
    lastError: { type: String, maxlength: 200 }, // short text, never a secret
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

fileDeletionSchema.pre("validate", function () {
  if (this.status === "deleted" && !this.deletedAt) {
    this.invalidate("deletedAt", "A deleted record needs a deletion time.");
  }
});

// --- Deletion history is never removed or replaced ---
const refuse = async function () {
  throw new Error("File deletion history cannot be removed or replaced.");
};

fileDeletionSchema.pre(
  [
    "replaceOne",
    "findOneAndReplace",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ],
  refuse
);
fileDeletionSchema.pre("deleteOne", { document: true, query: false }, refuse);

// Updates may only touch the progress fields.
fileDeletionSchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate"],
  async function () {
    const update = this.getUpdate() ?? {};
    const touched = new Set();

    for (const [key, value] of Object.entries(update)) {
      if (key.startsWith("$")) {
        Object.keys(value ?? {}).forEach((field) => touched.add(field));
      } else {
        touched.add(key);
      }
    }

    for (const field of touched) {
      if (!MUTABLE_FIELDS.has(field)) {
        throw new Error(`"${field}" is part of the approval history and cannot be changed.`);
      }
    }
  }
);

const FileDeletion = mongoose.model("FileDeletion", fileDeletionSchema);

export default FileDeletion;