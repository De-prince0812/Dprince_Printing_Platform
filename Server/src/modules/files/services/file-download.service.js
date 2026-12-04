
import cloudinary from "../../../config/cloudinary.js";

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

    const upstream = await fetch(downloadUrl, {
      method: "GET",
      redirect: "error",
    });

    if (!upstream.ok || !upstream.body) {
      console.error(
        `[files] Cloudinary download failed with status ${upstream.status}`
      );

      throw new FileDownloadError(
        "The file could not be retrieved. Please try again."
      );
    }

    return upstream;
  } catch (error) {
    if (error instanceof FileDownloadError) {
      throw error;
    }

    console.error("[files] Download retrieval failed:", error?.message);

    throw new FileDownloadError(
      "The file could not be retrieved. Please try again."
    );
  }
};
