import mongoose from "mongoose";
import File from "../models/file.model.js";
import { storeUploadedFile, UploadError } from "../services/file-storage.service.js";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  openStoredFileDownload,
  FileDownloadError,
} from "../services/file-download.service.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const isAdmin = (user) => user.roles.includes("admin");

// What the outside world may see. Never the storage id.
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
  status: file.deletionStatus === "deleted" ? "deleted" : "available",
  createdAt: file.createdAt,
  ...(isAdmin(viewer) ? { ownerId: file.ownerId } : {}),
});

const notFound = (res) =>
  res.status(404).json({ success: false, message: "File not found." });

export const uploadFile = async (req, res, next) => {
  try {
    const record = await storeUploadedFile({ user: req.user, file: req.file });

    return res.status(201).json({
      success: true,
      message: "File uploaded successfully",
      data: publicFile(record, req.user),
    });
  } catch (error) {
    if (error instanceof UploadError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

export const listFiles = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1),
      MAX_LIMIT
    );

    const filter = {
      businessId: req.user.businessId,
      deletionStatus: { $ne: "deleted" },
    };

    if (isAdmin(req.user)) {
      if (req.query.ownerId !== undefined) {
        const ownerId = req.query.ownerId;
        if (typeof ownerId !== "string" || !mongoose.isValidObjectId(ownerId)) {
          return res
            .status(400)
            .json({ success: false, message: "Invalid owner id." });
        }
        filter.ownerId = ownerId;
      }
    } else {
      // A customer only ever sees their own files.
      filter.ownerId = req.user.id;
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
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

export const getFile = async (req, res, next) => {
  try {
    const { fileId } = req.params;
    if (!mongoose.isValidObjectId(fileId)) return notFound(res);

    const file = await File.findOne({
      _id: fileId,
      businessId: req.user.businessId,
    }).lean();

    // Someone else's file looks exactly like a missing one.
    if (!file) return notFound(res);
    if (!isAdmin(req.user) && String(file.ownerId) !== String(req.user.id)) {
      return notFound(res);
    }

    return res.status(200).json({
      success: true,
      message: "File retrieved successfully",
      data: publicFile(file, req.user),
    });
  } catch (error) {
    next(error);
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
      deletionStatus: { $nin: ["approved", "deleted"] },
    }).lean();

    if (!file) {
      return notFound(res);
    }

    // Customers may download only files they own.
    // Admins may download files belonging to their business.
    if (
      !isAdmin(req.user) &&
      String(file.ownerId) !== String(req.user.id)
    ) {
      return notFound(res);
    }

    const upstream = await openStoredFileDownload(file);

    const filename = file.originalFilename;
    const fallbackFilename = filename
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_");

    res.setHeader("Content-Type", file.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodeFilename(filename)}`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Pragma", "no-cache");

    // Stream the file instead of loading the complete download into memory.
    await pipeline(Readable.fromWeb(upstream.body), res);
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
