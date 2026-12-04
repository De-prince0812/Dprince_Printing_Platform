import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import cloudinary from "../../../config/cloudinary.js";
import File from "../models/file.model.js";
import FileDeletion from "../models/file-deletion.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";

const REASON_MIN = 10;
const REASON_MAX = 500;
const ERROR_TEXT_MAX = 300; // matches the model
// A deletion stuck in "deleting" longer than this may be taken over.
const STALE_MS = 10 * 60 * 1000;

// Categories that may be deleted under the retention rule.
// Transfer receipts, chat attachments and saved artwork are excluded.
const DELETABLE_CATEGORIES = [
  "customer_upload",
  "design",
  "proof",
  "approved_proof",
  "production_file",
  "completed_job_file",
];

export class DeletionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "DeletionError";
    this.status = status;
  }
}

// The real storage call. Tests pass a replacement instead.
const defaultDestroyAsset = async ({ publicId, resourceType, deliveryType }) => {
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType,
    type: deliveryType,
    invalidate: true,
  });
  return result.result; // "ok" or "not found"
};

const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

// Keeps stored error text short and free of key-like values.
const safeErrorText = (error) =>
  String(error?.message ?? "Unknown error")
    .replace(/cloudinary:\/\/\S+/gi, "[hidden]")
    .replace(/(api_key|api_secret|signature)[=:\s"']+\S+/gi, "$1=[hidden]")
    .slice(0, ERROR_TEXT_MAX);

const executeDeletion = async ({ actor, deletionId, destroyAsset }) => {
  const staleBefore = new Date(Date.now() - STALE_MS);
  const attemptId = randomUUID(); // identifies THIS attempt

  // Claim the record. Only one attempt can hold it at a time.
  const claimed = await FileDeletion.findOneAndUpdate(
    {
      _id: deletionId,
      $or: [
        { status: { $in: ["approved", "failed"] } },
        { status: "deleting", lastAttemptAt: { $lt: staleBefore } },
      ],
    },
    {
      $set: { status: "deleting", lastAttemptAt: new Date(), attemptId },
      $inc: { attempts: 1 },
    },
    { returnDocument: "after" }
  );

  if (!claimed) {
    const current = await FileDeletion.findById(deletionId);
    return {
      state: current?.status === "deleted" ? "deleted" : "in_progress",
      deletion: current,
    };
  }

  // Only the CURRENT attempt may write a result.
  const thisAttempt = { _id: claimed._id, attemptId, status: "deleting" };

  try {
    const outcome = await destroyAsset(claimed.snapshot.storage);

    // "not found" means the asset is already gone, which is the goal.
    if (outcome !== "ok" && outcome !== "not found") {
      throw new Error(`Unexpected storage response: ${outcome}`);
    }

    const applied = await runInTransaction(async (session) => {
      const now = new Date();

      const result = await FileDeletion.updateOne(
        thisAttempt,
        { $set: { status: "deleted", deletedAt: now }, $unset: { lastError: 1 } },
        { session }
      );

      // A newer attempt took over: change nothing, record nothing.
      if (result.modifiedCount !== 1) return false;

      const file = await File.findById(claimed.fileId).session(session);
      if (file) {
        file.deletionStatus = "deleted";
        file.deletedAt = now;
        await file.save({ session });
      }

      await recordAudit({
        actor,
        action: AUDIT_ACTIONS.FILE_DELETED,
        targetType: "File",
        targetId: claimed.fileId,
        changes: { attempts: claimed.attempts, storageResult: outcome },
        reason: claimed.reason,
        session,
      });

      return true;
    });

    return {
      state: applied ? "deleted" : "in_progress",
      deletion: await FileDeletion.findById(claimed._id),
    };
  } catch (error) {
    // The approval stays on record. The Admin can retry.
    const marked = await FileDeletion.updateOne(thisAttempt, {
      $set: { status: "failed", lastError: safeErrorText(error) },
    });

    // A newer attempt took over: this old failure is not recorded.
    if (marked.modifiedCount !== 1) {
      return {
        state: "in_progress",
        deletion: await FileDeletion.findById(claimed._id),
      };
    }

    try {
      await recordAudit({
        actor,
        action: AUDIT_ACTIONS.FILE_DELETION_FAILED,
        targetType: "File",
        targetId: claimed.fileId,
        changes: { attempts: claimed.attempts },
        reason: claimed.reason,
      });
    } catch (auditError) {
      console.error("[files] Could not record the failed deletion:", auditError?.message);
    }

    return {
      state: "failed",
      deletion: await FileDeletion.findById(claimed._id),
    };
  }
};

export const requestFileDeletion = async ({
  actor,
  fileId,
  reason,
  destroyAsset = defaultDestroyAsset,
}) => {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (cleanReason.length < REASON_MIN || cleanReason.length > REASON_MAX) {
    throw new DeletionError(
      `A written reason of ${REASON_MIN} to ${REASON_MAX} characters is required.`
    );
  }
  if (!mongoose.isValidObjectId(fileId)) {
    throw new DeletionError("File not found.", 404);
  }

  // Step 1: record the approval, together with its audit entry.
  const deletion = await runInTransaction(async (session) => {
    const file = await File.findOne({
      _id: fileId,
      businessId: actor.businessId,
    }).session(session);
    if (!file) throw new DeletionError("File not found.", 404);

    if (file.deletionStatus === "deleted") {
      throw new DeletionError("This file has already been deleted.", 409);
    }

    const existing = await FileDeletion.exists({ fileId: file._id }).session(session);
    if (existing || file.deletionStatus === "approved") {
      throw new DeletionError(
        "Deletion was already approved for this file. If it failed, retry it instead.",
        409
      );
    }

    if (file.isSavedArtwork || file.category === "saved_artwork") {
      throw new DeletionError(
        "Saved artwork is exempt from retention-based deletion.",
        409
      );
    }
    if (!DELETABLE_CATEGORIES.includes(file.category)) {
      throw new DeletionError(
        "Files in this category follow their own retention rules and cannot be deleted here.",
        409
      );
    }
    if (!file.deliveryType) {
      throw new DeletionError(
        "This file has no recorded storage delivery type, so it cannot be deleted safely.",
        409
      );
    }

    // Two conditions, both required: formally eligible AND the date has passed.
    if (file.deletionStatus !== "eligible") {
      throw new DeletionError(
        "This file has not been marked eligible for deletion.",
        409
      );
    }
    if (!file.retentionEligibleAt || file.retentionEligibleAt > new Date()) {
      throw new DeletionError("This file is not yet eligible for deletion.", 409);
    }

    const now = new Date();

    const [created] = await FileDeletion.create(
      [
        {
          businessId: file.businessId,
          fileId: file._id,
          snapshot: {
            ownerId: file.ownerId,
            orderId: file.orderId,
            category: file.category,
            originalName: file.originalFilename,
            format: file.fileFormat,
            sizeBytes: file.sizeBytes,
            versionNumber: file.versionNumber,
            retentionEligibleAt: file.retentionEligibleAt,
            storage: {
              provider: file.storageProvider,
              publicId: file.storagePublicId,
              resourceType: file.resourceType,
              deliveryType: file.deliveryType,
            },
          },
          approvedBy: actor.id,
          approvedByRoles: actor.roles,
          reason: cleanReason,
          approvedAt: now,
        },
      ],
      { session }
    );

    file.deletionStatus = "approved";
    file.deletionApprovedBy = actor.id;
    file.deletionApprovedAt = now;
    file.deletionReason = cleanReason;
    await file.save({ session });

    // The audit entry records what kind of file, never its name.
    await recordAudit({
      actor,
      action: AUDIT_ACTIONS.FILE_DELETION_APPROVED,
      targetType: "File",
      targetId: file._id,
      changes: {
        category: file.category,
        format: file.fileFormat,
        sizeBytes: file.sizeBytes,
        versionNumber: file.versionNumber,
        ownerId: String(file.ownerId),
        orderId: file.orderId ? String(file.orderId) : null,
      },
      reason: cleanReason,
      session,
    });

    return created;
  });

  // Steps 2 and 3: remove the asset, then record the result.
  return executeDeletion({ actor, deletionId: deletion._id, destroyAsset });
};

export const retryFileDeletion = async ({
  actor,
  fileId,
  destroyAsset = defaultDestroyAsset,
}) => {
  if (!mongoose.isValidObjectId(fileId)) {
    throw new DeletionError("No deletion record found for this file.", 404);
  }

  const deletion = await FileDeletion.findOne({
    fileId,
    businessId: actor.businessId,
  });
  if (!deletion) {
    throw new DeletionError("No deletion record found for this file.", 404);
  }
  if (deletion.status === "deleted") {
    throw new DeletionError("This file has already been deleted.", 409);
  }

  return executeDeletion({ actor, deletionId: deletion._id, destroyAsset });
};