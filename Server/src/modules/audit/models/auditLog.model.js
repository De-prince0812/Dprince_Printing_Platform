import mongoose from "mongoose";
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from "../auditActions.js";

const auditLogSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      immutable: true,
    },

    // Who did it. "system" is for actions such as the seed script.
    actorType: {
      type: String,
      enum: ["user", "system"],
      default: "user",
      immutable: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: function () {
        return this.actorType === "user";
      },
      immutable: true,
    },
    // Their roles at that moment (roles can change later).
    actorRoles: {
      type: [String],
      default: [],
      immutable: true,
    },

    action: {
      type: String,
      required: true,
      enum: Object.values(AUDIT_ACTIONS),
      immutable: true,
    },

    // What was affected.
    targetType: {
      type: String,
      required: true,
      enum: AUDIT_TARGET_TYPES,
      immutable: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    // Short before/after summary. Never put passwords, tokens or cookies here.
    changes: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      immutable: true,
    },

    reason: {
      type: String,
      trim: true,
      maxlength: 500,
      immutable: true,
    },
  },
  {
    // Entries are created once, so we only keep createdAt.
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// --- Append-only: refuse every change after creation ---
const refuse = async function () {
  throw new Error("Audit log entries cannot be changed or deleted.");
};

// Operations run on the model/query, e.g. AuditLog.updateOne(...)
auditLogSchema.pre(
  [
    "updateOne",
    "updateMany",
    "replaceOne",
    "findOneAndUpdate",
    "findOneAndReplace",
    "findOneAndDelete",
    "deleteOne",
    "deleteMany",
  ],
  refuse
);

// Operations run on a single loaded entry, e.g. entry.deleteOne()
auditLogSchema.pre("deleteOne", { document: true, query: false }, refuse);
auditLogSchema.pre("updateOne", { document: true, query: false }, refuse);

// Saving an entry that already exists would be an edit.
auditLogSchema.pre("save", async function () {
  if (!this.isNew) {
    throw new Error("Audit log entries cannot be changed or deleted.");
  }
});

// Fast lookup for "newest entries of this business".
auditLogSchema.index({ businessId: 1, createdAt: -1 });

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

export default AuditLog;