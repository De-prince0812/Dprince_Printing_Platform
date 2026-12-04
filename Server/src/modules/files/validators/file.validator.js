import { fileTypeFromBuffer } from "file-type";
import yauzl from "yauzl";

const MAX_FILE_SIZE = 10_000_000;
const MAX_DOCX_UNCOMPRESSED_SIZE = 50_000_000;
const MAX_DOCX_ENTRIES = 5000;

// Approved launch formats.
const ALLOWED_FORMATS = ["jpg", "jpeg", "png", "pdf", "psd", "svg", "docx"];

const MIME_TYPES = {
  svg: "image/svg+xml",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

// ---------- DOCX ----------

// A DOCX is a ZIP archive. We check its structure without unpacking it.
const validateDocx = (buffer) => {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, autoClose: true },
      (error, zipfile) => {
        if (error) {
          return reject(new Error("Invalid DOCX archive."));
        }

        const requiredEntries = new Set(["[Content_Types].xml", "word/document.xml"]);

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
          // A real .docx never carries macros or ActiveX controls.
          if (
            /(^|\/)vbaProject\.bin$/i.test(entry.fileName) ||
            /^word\/activeX\//i.test(entry.fileName)
          ) {
            return fail("DOCX files containing macros or ActiveX controls are not accepted.");
          }

          requiredEntries.delete(entry.fileName);
          zipfile.readEntry();
        });

        zipfile.on("end", () => {
          if (settled) return;
          settled = true;

          if (requiredEntries.size > 0) {
            return reject(new Error("File is not a valid Word DOCX document."));
          }
          resolve(true);
        });

        zipfile.readEntry();
      }
    );
  });
};

// ---------- SVG ----------
// SVG can carry scripts and links, so it is download-only AND checked here.
// The only references we allow are to something inside the same file (#id)
// or to an embedded PNG, JPEG, GIF or WebP picture.

const ALLOWED_REFERENCE = /^(#|data:image\/(?:png|jpe?g|gif|webp);base64,)/i;

// XML only allows numeric character references such as &#115;
const decodeNumericEntities = (text) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));

const validateSvg = (buffer) => {
  const content = buffer.toString("utf8").replace(/^\uFEFF/, "").trim();

  if (content.includes("\u0000")) {
    throw new Error("Invalid SVG encoding.");
  }

  if (/<!DOCTYPE|<!ENTITY/i.test(content)) {
    throw new Error("SVG documents containing DTD or entities are not accepted.");
  }

  // The first real element must be <svg>. Only an XML declaration and
  // comments may come before it, and nothing may follow </svg>.
  const withoutProlog = content
    .replace(/^(?:\s*(?:<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->))*/i, "")
    .trimStart();

  if (!/^<svg(?:\s|>)/i.test(withoutProlog) || !/<\/svg\s*>\s*$/i.test(content)) {
    throw new Error("Invalid SVG document.");
  }

  if (/<script\b/i.test(content)) {
    throw new Error("SVG documents containing scripts are not accepted.");
  }

  if (/<\s*(?:foreignObject|iframe|embed|object)\b/i.test(content)) {
    throw new Error("SVG documents containing embedded web content are not accepted.");
  }

  if (/\bon[a-z]+\s*=/i.test(content)) {
    throw new Error("SVG documents containing event handlers are not accepted.");
  }

  // Catches java&#115;cript: and java<tab>script: too.
  const normalised = decodeNumericEntities(content).replace(/[\s\u0000-\u001f]+/g, "");
  if (/javascript:|vbscript:|data:text\/html/i.test(normalised)) {
    throw new Error("SVG documents containing script links are not accepted.");
  }

  const externalContent = "SVG documents may not link to external content.";

  for (const match of content.matchAll(/(?:xlink:)?\bhref\s*=\s*(["'])(.*?)\1/gis)) {
    if (!ALLOWED_REFERENCE.test(decodeNumericEntities(match[2]).trim())) {
      throw new Error(externalContent);
    }
  }

  if (/@import\b/i.test(content)) {
    throw new Error(externalContent);
  }

  for (const match of content.matchAll(/url\(\s*(["']?)\s*([^)"']*)/gi)) {
    if (!ALLOWED_REFERENCE.test(decodeNumericEntities(match[2]).trim())) {
      throw new Error(externalContent);
    }
  }

  return true;
};

// ---------- JPG, PNG, PDF, PSD ----------

const validateBinaryFormat = async (buffer, extension) => {
  const detected = await fileTypeFromBuffer(buffer);

  if (!detected) {
    throw new Error("Unable to identify the actual file format.");
  }

  const detectedExtension = detected.ext === "jpg" ? ["jpg", "jpeg"] : [detected.ext];

  if (!detectedExtension.includes(extension)) {
    throw new Error(
      `File extension does not match its actual format. Expected ${extension}.`
    );
  }

  return detected.mime;
};

// ---------- Main validation ----------

export const validateUploadedFile = async ({ buffer, originalFilename }) => {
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

  // The name must really end in ".something", not just BE the extension.
  const name = originalFilename.trim();
  const dot = name.lastIndexOf(".");

  if (dot <= 0 || dot === name.length - 1) {
    throw new Error("The file name must include its extension, for example design.pdf.");
  }

  const extension = name.slice(dot + 1).toLowerCase();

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

  return { fileFormat: extension, mimeType, sizeBytes };
};