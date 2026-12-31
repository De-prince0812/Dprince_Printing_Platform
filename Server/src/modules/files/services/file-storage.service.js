import { randomUUID } from "node:crypto";
import cloudinary from "../../../config/cloudinary.js";
import File from "../models/file.model.js";
import { validateUploadedFile } from "../validators/file.validator.js";
import {
  MAX_UPLOAD_BYTES,
  TOO_LARGE_MESSAGE,
} from "../middleware/upload.middleware.js";

export class UploadError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

const IMAGE_FORMATS = new Set(["jpg", "jpeg", "png"]);

// Keeps only the file name: no folders, no control characters.
const cleanFilename = (value) => {
  const base = String(value ?? "").split(/[\\/]/).pop();
  return [...base]
    .filter((char) => char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127)
    .join("")
    .trim();
};

const uploadToCloudinary = (buffer, options) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) =>
      error ? reject(error) : resolve(result)
    );
    stream.end(buffer);
  });

// Best effort. If it fails, the id is logged so it can be cleaned up by hand.
const removeAsset = async (publicId, resourceType) => {
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: "authenticated",
      invalidate: true,
    });
  } catch (error) {
    console.error(
      `[files] Orphaned storage asset (${resourceType}) ${publicId}: ${error?.message}`
    );
  }
};

export const storeUploadedFile = async ({ user, file, record = {} }) => {
  if (!file) {
    throw new UploadError('Please choose a file to upload (form field "file").');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new UploadError(TOO_LARGE_MESSAGE, 413);
  }

  const originalFilename = cleanFilename(file.originalname);
  if (!originalFilename) {
    throw new UploadError("The file name is not valid.");
  }

  // The validator checks the REAL file type and the rules for each format.
  let checked;
  try {
    checked = await validateUploadedFile({
      buffer: file.buffer,
      originalFilename,
    });
  } catch (error) {
    throw new UploadError(error?.message || "This file could not be accepted.");
  }

  const { fileFormat, mimeType } = checked;
  const sizeBytes = checked.sizeBytes ?? file.buffer.length;

  const resourceType = IMAGE_FORMATS.has(fileFormat) ? "image" : "raw";
  const base = `dprince/${user.businessId}/${user.id}/${randomUUID()}`;
  const publicId = resourceType === "raw" ? `${base}.${fileFormat}` : base;

  let uploaded;
  try {
    uploaded = await uploadToCloudinary(file.buffer, {
      resource_type: resourceType,
      type: "authenticated", // private: only signed requests can fetch it
      public_id: publicId,
      timeout: 180000, // 3 minutes, for slow connections
      unique_filename: false,
      overwrite: false,
    });
  } catch (error) {
    console.error("[files] Storage upload failed:", error?.message);
    throw new UploadError("The file could not be stored. Please try again.", 502);
  }

  if (uploaded.type !== "authenticated" || uploaded.resource_type !== resourceType) {
    await removeAsset(uploaded.public_id, uploaded.resource_type);
    console.error("[files] Storage returned an unexpected delivery type.");
    throw new UploadError("The file could not be stored. Please try again.", 502);
  }

  try {
    return await File.create({
      businessId: user.businessId,
      ownerId: user.id,
      uploadedBy: user.id,
      category: "customer_upload",
      ...record, // set by server code only, never from a request
      originalFilename,
      fileFormat,
      mimeType,
      sizeBytes,
      storageProvider: "cloudinary",
      storagePublicId: uploaded.public_id,
      resourceType,
      deliveryType: "authenticated",
    });
  } catch (error) {
    // Do not leave an unrecorded file in storage.
    await removeAsset(uploaded.public_id, resourceType);
    throw error;
  }
};

// Deletes only a newly uploaded, unlinked, unapproved file (a design unless said otherwise).
// A file already converted into a proof cannot match this filter.
export const discardUnsentStoredFile = async ({
  fileId,
  businessId,
  uploaderId,
  category = "design",
}) => {
  if (!fileId || !businessId || !uploaderId) {
    return false;
  }

  const record = await File.findOneAndDelete({
    _id: fileId,
    businessId,
    uploadedBy: uploaderId,
    category,
    orderId: null,
    isApproved: false,
    isLocked: false,
    approvalId: null,
  });

  if (!record) {
    return false;
  }

  await removeAsset(record.storagePublicId, record.resourceType);
  return true;
};
