import mongoose from "mongoose";
import FileDeletion from "../models/file-deletion.model.js";
import {
  requestFileDeletion,
  retryFileDeletion,
  DeletionError,
} from "../services/file-deletion.service.js";

const MAX_LIMIT = 50;

// A populated approver shows name and email. Otherwise just the id.
const approverOf = (value) =>
  value && value.name
    ? { id: value._id, name: value.name, email: value.email }
    : value ?? null;

const publicDeletion = (record) => ({
  id: record._id,
  fileId: record.fileId,
  status: record.status,
  attempts: record.attempts,
  reason: record.reason,
  approvedBy: approverOf(record.approvedBy),
  approvedAt: record.approvedAt,
  deletedAt: record.deletedAt ?? null,
  lastError: record.lastError ?? null,
  file: {
    category: record.snapshot?.category,
    originalName: record.snapshot?.originalName,
    format: record.snapshot?.format,
    sizeBytes: record.snapshot?.sizeBytes,
    versionNumber: record.snapshot?.versionNumber,
  },
});

const sendOutcome = (res, outcome, deletedStatus) => {
  const data = publicDeletion(outcome.deletion);

  if (outcome.state === "deleted") {
    return res.status(deletedStatus).json({
      success: true,
      message: "File permanently deleted",
      data,
    });
  }
  if (outcome.state === "in_progress") {
    return res.status(409).json({
      success: false,
      message: "A deletion attempt is already in progress for this file.",
      data,
    });
  }
  return res.status(502).json({
    success: false,
    message:
      "The deletion was approved and recorded, but the file could not be removed from storage. Use retry.",
    data,
  });
};

const handle = (error, res, next) => {
  if (error instanceof DeletionError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  // Two approvals for the same file at the same moment.
  if (error?.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "Deletion was already approved for this file.",
    });
  }
  return next(error);
};

export const approveFileDeletion = async (req, res, next) => {
  try {
    const outcome = await requestFileDeletion({
      actor: req.user,
      fileId: req.params.fileId,
      reason: req.body?.reason,
    });
    return sendOutcome(res, outcome, 201);
  } catch (error) {
    return handle(error, res, next);
  }
};

export const retryDeletion = async (req, res, next) => {
  try {
    const outcome = await retryFileDeletion({
      actor: req.user,
      fileId: req.params.fileId,
    });
    return sendOutcome(res, outcome, 200);
  } catch (error) {
    return handle(error, res, next);
  }
};

export const getFileDeletion = async (req, res, next) => {
  try {
    const { fileId } = req.params;
    const record = mongoose.isValidObjectId(fileId)
      ? await FileDeletion.findOne({ fileId, businessId: req.user.businessId })
          .populate("approvedBy", "name email")
          .lean()
      : null;

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "No deletion record found for this file.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Deletion record retrieved successfully",
      data: publicDeletion(record),
    });
  } catch (error) {
    next(error);
  }
};

export const listFileDeletions = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || 20, 1),
      MAX_LIMIT
    );
    const filter = { businessId: req.user.businessId };

    const [records, total] = await Promise.all([
      FileDeletion.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("approvedBy", "name email")
        .lean(),
      FileDeletion.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Deletion history retrieved successfully",
      data: records.map(publicDeletion),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};