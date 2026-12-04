import cloudinary from "../../../config/cloudinary.js";

// How long to wait for Cloudinary to START answering. Once the file is
// streaming, a slow connection is not cut off.
const HEADER_TIMEOUT_MS = 20_000;

export class FileDownloadError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "FileDownloadError";
    this.status = status;
  }
}

export const openStoredFileDownload = async (file) => {
  if (
    file.storageProvider !== "cloudinary" ||
    file.deliveryType !== "authenticated" ||
    !["image", "raw"].includes(file.resourceType)
  ) {
    throw new FileDownloadError("This file cannot be downloaded.", 404);
  }

  try {
    const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60;

    // This signed address is used only here, on the server, and is never
    // sent to the browser or written to a log.
    const downloadUrl = cloudinary.utils.private_download_url(
      file.storagePublicId,
      file.fileFormat,
      {
        resource_type: file.resourceType,
        type: file.deliveryType,
        expires_at: expiresAt,
        attachment: true,
      }
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEADER_TIMEOUT_MS);

    let upstream;
    try {
      upstream = await fetch(downloadUrl, {
        method: "GET",
        redirect: "error",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!upstream.ok || !upstream.body) {
      console.error(`[files] Cloudinary download failed with status ${upstream.status}`);

      throw new FileDownloadError("The file could not be retrieved. Please try again.");
    }

    return upstream;
  } catch (error) {
    if (error instanceof FileDownloadError) {
      throw error;
    }

    console.error("[files] Download retrieval failed:", error?.name || error?.message);

    throw new FileDownloadError("The file could not be retrieved. Please try again.");
  }
};