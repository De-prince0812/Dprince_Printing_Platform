import { isAssigned } from "../../orderAssignments/services/order-assignment.service.js";
import mongoose from "mongoose";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import File from "../models/file.model.js";
import Order from "../../orders/models/order.model.js";

import {
  storeUploadedFile,
  UploadError,
} from "../services/file-storage.service.js";

import {
  openStoredFileDownload,
  FileDownloadError,
} from "../services/file-download.service.js";

import {
  canAccessFile,
  fileListConditions,
  FILE_ACTIONS,
} from "../services/file-access.service.js";

import { isInPersonReview } from "../../proofs/services/proof.service.js";
import { isCustomerOrderFile } from "../services/customer-order-file.service.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const hasRole = (user, role) =>
  Array.isArray(user?.roles) && user.roles.includes(role);

// What the outside world may see. Never expose the storage ID.
const publicFile = (file, viewer) => ({
  id: file._id,
  category: file.category,
  originalFilename: file.originalFilename,
  fileFormat: file.fileFormat,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
  versionNumber: file.versionNumber,
  versionGroupId: file.versionGroupId,
  isApproved: file.isApproved,
  isLocked: file.isLocked,
  isSavedArtwork: file.isSavedArtwork,
  status:
    file.deletionStatus === "deleted"
      ? "deleted"
      : "available",
  createdAt: file.createdAt,

  ...(hasRole(viewer, "admin") || hasRole(viewer, "secretary")
    ? { ownerId: file.ownerId }
    : {}),
});

const notFound = (res) =>
  res.status(404).json({
    success: false,
    message: "File not found.",
  });

// Confirm that the order exists, is submitted, and belongs
// to the Secretary's business.
//
// Customer type is deliberately not checked:
// registered and walk-in orders are both eligible.
const isEligibleOrder = async ({ user, orderId }) => {
  if (!user?.businessId || !orderId) {
    return false;
  }

  try {
    const order = await Order.exists({
      _id: orderId,
      businessId: user.businessId,
      submittedAt: { $ne: null },
    });

    return Boolean(order);
  } catch {
    return false;
  }
};

export const uploadFile = async (req, res, next) => {
  try {
    const record = await storeUploadedFile({
      user: req.user,
      file: req.file,
    });

    return res.status(201).json({
      success: true,
      message: "File uploaded successfully",
      data: publicFile(record, req.user),
    });
  } catch (error) {
    if (error instanceof UploadError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};

export const listFiles = async (req, res, next) => {
  try {
    const page = Math.max(
      parseInt(req.query.page, 10) || 1,
      1
    );

    const limit = Math.min(
      Math.max(
        parseInt(req.query.limit, 10) || DEFAULT_LIMIT,
        1
      ),
      MAX_LIMIT
    );

    let approvedOrderIds = [];
    let customerOrderIds = [];

    // Retrieve submitted orders in this business for the
    // Secretary's approved-final-design section.
    if (
      hasRole(req.user, "secretary") &&
      !hasRole(req.user, "admin")
    ) {
      const orders = await Order.find({
        businessId: req.user.businessId,
        submittedAt: { $ne: null },
      })
        .select("_id")
        .lean();

      approvedOrderIds = orders.map((order) => order._id);
    }

    // Customers may list proofs only from their own submitted
    // registered orders. Walk-in orders are never included here.
    if (
      hasRole(req.user, "customer") &&
      !hasRole(req.user, "admin")
    ) {
      const orders = await Order.find({
        businessId: req.user.businessId,
        customerType: "registered",
        customerId: req.user.id,
        submittedAt: { $ne: null },
      })
        .select("_id")
        .lean();

      customerOrderIds = orders.map((order) => order._id);
    }

    const conditions = fileListConditions(req.user, {
      approvedOrderIds,
      customerOrderIds,
    });

    if (conditions.length === 0) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to files.",
      });
    }

    const filter = {
      businessId: req.user.businessId,
      deletionStatus: { $ne: "deleted" },
      $or: conditions,
    };

    // Only staff who may see other people's files can filter by owner.
    if (
      req.query.ownerId !== undefined &&
      (hasRole(req.user, "admin") ||
        hasRole(req.user, "secretary"))
    ) {
      const ownerId = req.query.ownerId;

      if (
        typeof ownerId !== "string" ||
        !mongoose.isValidObjectId(ownerId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid owner id.",
        });
      }

      filter.ownerId = ownerId;
    }

    const [files, total] = await Promise.all([
      File.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      File.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Files retrieved successfully",
      data: files.map((file) => publicFile(file, req.user)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getFile = async (req, res, next) => {
  try {
    const { fileId } = req.params;

    if (!mongoose.isValidObjectId(fileId)) {
      return notFound(res);
    }

    const file = await File.findOne({
      _id: fileId,
      businessId: req.user.businessId,
    }).lean();

    if (
      !file ||
      !(await canAccessFile({ isAssigned, isInPersonReview,
        user: req.user,
        file,
        action: FILE_ACTIONS.VIEW,
        isEligibleOrder,
        isCustomerOrderFile,
      }))
    ) {
      return notFound(res);
    }

    return res.status(200).json({
      success: true,
      message: "File retrieved successfully",
      data: publicFile(file, req.user),
    });
  } catch (error) {
    return next(error);
  }
};

const encodeFilename = (filename) =>
  encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );

export const downloadFile = async (req, res, next) => {
  try {
    const { fileId } = req.params;

    if (!mongoose.isValidObjectId(fileId)) {
      return notFound(res);
    }

    const file = await File.findOne({
      _id: fileId,
      businessId: req.user.businessId,
    }).lean();

    if (
      !file ||
      !(await canAccessFile({ isAssigned, isInPersonReview,
        user: req.user,
        file,
        action: FILE_ACTIONS.DOWNLOAD,
        isEligibleOrder,
        isCustomerOrderFile,
      }))
    ) {
      return notFound(res);
    }

    const upstream = await openStoredFileDownload(file);

    const filename = file.originalFilename;

    const fallbackFilename = filename
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_");

    // SVG files are download-only because SVG can contain scripts.
    const contentType =
      file.fileFormat === "svg"
        ? "application/octet-stream"
        : file.mimeType;

    res.setHeader("Content-Type", contentType);

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodeFilename(filename)}`
    );

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Pragma", "no-cache");

    await pipeline(
      Readable.fromWeb(upstream.body),
      res
    );
  } catch (error) {
    if (error instanceof FileDownloadError) {
      if (res.headersSent) {
        return res.destroy(error);
      }

      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    if (res.headersSent) {
      return res.destroy(error);
    }

    return next(error);
  }
};
