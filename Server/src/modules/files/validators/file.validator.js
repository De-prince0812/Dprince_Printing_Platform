
import { fileTypeFromBuffer } from "file-type";
import yauzl from "yauzl";

const MAX_FILE_SIZE = 10_000_000;
const MAX_DOCX_UNCOMPRESSED_SIZE = 50_000_000;
const MAX_DOCX_ENTRIES = 5000;

const ALLOWED_FORMATS = [
  "jpg",
  "jpeg",
  "png",
  "pdf",
  "psd",
  "svg",
  "docx",
];

const MIME_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  pdf: "application/pdf",
  psd: "image/vnd.adobe.photoshop",
  svg: "image/svg+xml",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

// Check whether a DOCX file is a valid Word document archive.
const validateDocx = (buffer) => {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, autoClose: true },
      (error, zipfile) => {
        if (error) {
          return reject(new Error("Invalid DOCX archive."));
        }

        const requiredEntries = new Set([
          "[Content_Types].xml",
          "word/document.xml",
        ]);

        let entryCount = 0;
        let totalUncompressedSize = 0;
        let settled = false;

        const fail = (message) => {
          if (settled) return;
          settled = true;
          zipfile.close();
          reject(new Error(message));
        };

        zipfile.on("error", () => {
          if (settled) return;
          settled = true;
          reject(new Error("Unable to inspect DOCX archive."));
        });

        zipfile.on("entry", (entry) => {
          if (settled) return;

          entryCount += 1;
          totalUncompressedSize += entry.uncompressedSize;

          if (entryCount > MAX_DOCX_ENTRIES) {
            return fail("DOCX contains too many archive entries.");
          }

          if (totalUncompressedSize > MAX_DOCX_UNCOMPRESSED_SIZE) {
            return fail("DOCX expands beyond the permitted size.");
          }

          // Reject encrypted archive entries.
          if (entry.generalPurposeBitFlag & 0x1) {
            return fail("Encrypted DOCX files are not accepted.");
          }

          requiredEntries.delete(entry.fileName);
          zipfile.readEntry();
        });

        zipfile.on("end", () => {
          if (settled) return;
          settled = true;

          if (requiredEntries.size > 0) {
            return reject(
              new Error("File is not a valid Word DOCX document.")
            );
          }

          resolve(true);
        });

        zipfile.readEntry();
      }
    );
  });
};

// Basic SVG structure check. SVG files will be download-only.

const validateSvg = (buffer) => {
  const content = buffer.toString("utf8").replace(/^\uFEFF/, "").trim();

  if (content.includes("\u0000")) {
    throw new Error("Invalid SVG encoding.");
  }

  if (/<!DOCTYPE|<!ENTITY/i.test(content)) {
    throw new Error(
      "SVG documents containing DTD or entities are not accepted."
    );
  }

  if (/<script\b/i.test(content)) {
    throw new Error("SVG documents containing scripts are not accepted.");
  }

  if (/\bon[a-z]+\s*=/i.test(content)) {
    throw new Error(
      "SVG documents containing event handlers are not accepted."
    );
  }

  if (/javascript\s*:/i.test(content)) {
    throw new Error(
      "SVG documents containing JavaScript links are not accepted."
    );
  }

  const hasSvgRoot = /<svg(?:\s|>)/i.test(content);
  const hasSvgClosingTag = /<\/svg\s*>/i.test(content);

  if (!hasSvgRoot || !hasSvgClosingTag) {
    throw new Error("Invalid SVG document.");
  }

  return true;
};


// EPS can use either its text header or binary header.
const validateEps = (buffer) => {
  const binaryHeader = Buffer.from([0xc5, 0xd0, 0xd3, 0xc6]);

  const hasBinaryHeader = buffer.subarray(0, 4).equals(binaryHeader);
  const header = buffer.subarray(0, 512).toString("latin1");

  const hasTextHeader =
    /^%!PS-Adobe-[\d.]+\s+EPSF-/m.test(header);

  if (!hasBinaryHeader && !hasTextHeader) {
    throw new Error("Invalid EPS file.");
  }

  return true;
};

// Illustrator files must contain Illustrator-specific identification.
const validateAi = (buffer) => {
  const content = buffer.subarray(0, 1_000_000).toString("latin1");

  const isPdfBasedAi =
    content.startsWith("%PDF-") &&
    /Adobe Illustrator|AIPrivateData/i.test(content);

  const isPostScriptAi =
    content.startsWith("%!PS-") &&
    /Adobe Illustrator|%%AI/i.test(content);

  if (!isPdfBasedAi && !isPostScriptAi) {
    throw new Error("Invalid or unrecognized Adobe Illustrator file.");
  }

  return true;
};

const validateBinaryFormat = async (buffer, extension) => {
  const detected = await fileTypeFromBuffer(buffer);

  if (!detected) {
    throw new Error("Unable to identify the actual file format.");
  }

  const detectedExtension =
    detected.ext === "jpg" ? ["jpg", "jpeg"] : [detected.ext];

  if (!detectedExtension.includes(extension)) {
    throw new Error(
      `File extension does not match its actual format. Expected ${extension}.`
    );
  }

  return detected.mime;
};

// Main file validation function.
export const validateUploadedFile = async ({
  buffer,
  originalFilename,
}) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("A valid, non-empty file buffer is required.");
  }

  const sizeBytes = buffer.length;

  if (sizeBytes > MAX_FILE_SIZE) {
    throw new Error("File exceeds the maximum allowed size of 10 MB.");
  }

  if (
    typeof originalFilename !== "string" ||
    originalFilename.trim().length === 0 ||
    originalFilename.length > 255
  ) {
    throw new Error("Invalid original filename.");
  }

  const extension = originalFilename
    .split(".")
    .pop()
    .toLowerCase();

  if (!ALLOWED_FORMATS.includes(extension)) {
    throw new Error("This file format is not supported.");
  }

  let mimeType;

  switch (extension) {
    case "svg":
      validateSvg(buffer);
      mimeType = MIME_TYPES.svg;
      break;

    case "docx":
      await validateDocx(buffer);
      mimeType = MIME_TYPES.docx;
      break;

    default:
      mimeType = await validateBinaryFormat(buffer, extension);
  }

  return {
    fileFormat: extension,
    mimeType,
    sizeBytes,
  };
};
