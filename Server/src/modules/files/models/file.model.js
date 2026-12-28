
import mongoose from "mongoose";

const fileSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      index: true,
      immutable: true,
    },

    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
      immutable: true,
    },

    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
      index: true,
      
    },

    category: {
      type: String,
      enum: [
        "customer_upload",
        "design",
        "proof",
        "approved_proof",
        "production_file",
        "completed_job_file",
        "transfer_receipt",
        "chat_attachment",
        "saved_artwork",
      ],
      required: true,
    },

    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
      immutable: true,
    },

    // Approved launch formats only.
    fileFormat: {
      type: String,
      enum: ["jpg", "jpeg", "png", "pdf", "psd", "svg", "docx"],
      required: true,
      immutable: true,
    },

    mimeType: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },

    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
      max: 10_000_000,
      immutable: true,
    },

    storageProvider: {
      type: String,
      enum: ["cloudinary"],
      default: "cloudinary",
      required: true,
      immutable: true,
    },

    storagePublicId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      immutable: true
    },

    resourceType: {
      type: String,
      enum: ["image", "raw"],
      required: true,
      immutable: true,
    },

    // Every version in a group shares the same versionGroupId.
    // The first version uses its own _id.
    versionGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "File",
      default: null,
      index: true,
    },

    previousVersionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "File",
      default: null,
      immutable: true,
    },

    versionNumber: {
      type: Number,
      default: 1,
      min: 1,
      required: true,
      immutable: true,
    },

    isApproved: {
      type: Boolean,
      default: false,
    },

    // The decision record. A walk-in approval has this but no approver account.
    approvalId: { type: mongoose.Schema.Types.ObjectId, ref: "ProofApproval", default: null },

    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    approvedAt: {
      type: Date,
      default: null,
    },

    isLocked: {
      type: Boolean,
      default: false,
    },

    lockedAt: {
      type: Date,
      default: null,
    },

    isSavedArtwork: {
      type: Boolean,
      default: false,
    },

    retentionEligibleAt: {
      type: Date,
      default: null,
      index: true,
    },

    deliveryType: {
      type: String,
      enum: ["authenticated", "private"],
      default: "authenticated",
      required: true,
      immutable: true,
    },


    deletionStatus: {
      type: String,
      enum: ["not_eligible", "eligible", "approved", "deleted"],
      default: "not_eligible",
    },

    deletionApprovedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    deletionApprovedAt: {
      type: Date,
      default: null,
    },

    deletionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Initialize the first version's group ID automatically.
fileSchema.pre("validate", function () {
  if (!this.versionGroupId && this.versionNumber === 1) {
    this.versionGroupId = this._id;
  }
});

// Approval and locking are one-way: they cannot be switched off later.
fileSchema.pre("validate", function () {
  if (this.isNew) return;

  if (this.isModified("isApproved") && !this.isApproved) {
    this.invalidate("isApproved", "An approved file cannot be un-approved.");
  }
  if (this.isModified("isLocked") && !this.isLocked) {
    this.invalidate("isLocked", "A locked file cannot be unlocked.");
  }
});

// Keep approval and locking records consistent.
fileSchema.pre("validate", function () {
  if (this.isApproved && ((!this.approvedBy && !this.approvalId) || !this.approvedAt)) {
    this.invalidate(
      "isApproved",
      "An approved file must have an approver and approval timestamp."
    );
  }

  if (this.isLocked && (!this.isApproved || !this.lockedAt)) {
    this.invalidate(
      "isLocked",
      "A locked file must be approved and have a lock timestamp."
    );
  }

  if (this.isSavedArtwork &&
      ["eligible", "approved", "deleted"].includes(this.deletionStatus)) {
    this.invalidate(
      "deletionStatus",
      "Saved artwork is exempt from retention-based deletion."
    );
  }

  if (
    ["approved", "deleted"].includes(this.deletionStatus) &&
    (!this.deletionApprovedBy ||
      !this.deletionApprovedAt ||
      !this.deletionReason)
  ) {
    this.invalidate(
      "deletionStatus",
      "Approved deletion requires an Admin, timestamp, and reason."
    );
  }

  if (
    this.deletionStatus === "deleted" &&
    !this.deletedAt
  ) {
    this.invalidate(
      "deletedAt",
      "A deleted file must have a deletion timestamp."
    );
  }

  if (
    this.deletionStatus === "eligible" &&
    !this.retentionEligibleAt
  ) {
    this.invalidate(
      "retentionEligibleAt",
      "An eligible file must have a retention eligibility date."
    );
  }
});

// Prevent duplicate version numbers within a version group.
fileSchema.index(
  { versionGroupId: 1, versionNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      versionGroupId: { $type: "objectId" },
    },
  }
);

const File = mongoose.model("File", fileSchema);

export default File;