import mongoose from "mongoose";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import File from "../models/file.model.js";
import { storeUploadedFile, UploadError } from "../services/file-storage.service.js";
import {
  openStoredFileDownload,
  FileDownloadError,
} from "../services/file-download.service.js";
import {
  canAccessFile,
  fileListConditions,
  FILE_ACTIONS,
} from "../services/file-access.service.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const hasRole = (user, role) => user.roles.includes(role);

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
  // Staff who see other people's files need to know whose they are.
  ...(hasRole(viewer, "admin") || hasRole(viewer, "secretary")
    ? { ownerId: file.ownerId }
    : {}),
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

    // What this person may list comes from the central rules.
    const conditions = fileListConditions(req.user);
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

    // Only staff who see other people's files may narrow by owner.
    if (
      req.query.ownerId !== undefined &&
      (hasRole(req.user, "admin") || hasRole(req.user, "secretary"))
    ) {
      const ownerId = req.query.ownerId;
      if (typeof ownerId !== "string" || !mongoose.isValidObjectId(ownerId)) {
        return res.status(400).json({ success: false, message: "Invalid owner id." });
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

    // A file you may not open looks exactly like a missing one.
    if (
      !file ||
      !(await canAccessFile({ user: req.user, file, action: FILE_ACTIONS.VIEW }))
    ) {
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
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );

export const downloadFile = async (req, res, next) => {
  try {
    const { fileId } = req.params;
    if (!mongoose.isValidObjectId(fileId)) return notFound(res);

    const file = await File.findOne({
      _id: fileId,
      businessId: req.user.businessId,
    }).lean();

    // The same central rules as listing and viewing.
    if (
      !file ||
      !(await canAccessFile({ user: req.user, file, action: FILE_ACTIONS.DOWNLOAD }))
    ) {
      return notFound(res);
    }

    const upstream = await openStoredFileDownload(file);

    const filename = file.originalFilename;
    const fallbackFilename = filename
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_");

    // SVG can carry scripts. Never label it as an image: it is download-only.
    const contentType =
      file.fileFormat === "svg" ? "application/octet-stream" : file.mimeType;

    res.setHeader("Content-Type", contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodeFilename(filename)}`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Pragma", "no-cache");

    // Stream the file instead of loading it all into memory.
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch (error) {
    if (error instanceof FileDownloadError) {
      if (res.headersSent) return res.destroy(error);

      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    if (res.headersSent) return res.destroy(error);

    return next(error);
  }
};