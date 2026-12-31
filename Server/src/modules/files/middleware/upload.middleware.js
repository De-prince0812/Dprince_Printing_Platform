import multer from "multer";

export const MAX_UPLOAD_BYTES = 10_000_000;
export const TOO_LARGE_MESSAGE =
  "The file is larger than 10 MB (10,000,000 bytes).";

// Room for the multipart wrapping around the file itself.
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 100_000;

const makeUpload = (fields) => multer({
  storage: multer.memoryStorage(),
  limits: {
    // One byte of headroom, so our own check can apply the exact rule
    // (more than 10,000,000 bytes is too large).
    fileSize: MAX_UPLOAD_BYTES + 1,
    files: 1,
    fields,
    parts: fields + 1,
    fieldSize: 1024,
  },
});

const tooLarge = (res) => {
  // Do not keep reading a body we have already refused.
  res.set("Connection", "close");
  return res.status(413).json({ success: false, message: TOO_LARGE_MESSAGE });
};

// Browsers send UTF-8 file names, but the parser reads them as Latin-1,
// so "café.png" arrives as "cafÃ©.png". Repair that, and leave a name
// alone if repairing makes no sense.
const fixFilenameEncoding = (name) => {
  const repaired = Buffer.from(name, "latin1").toString("utf8");
  return repaired.includes("\uFFFD") ? name : repaired;
};

const singleFile = (upload) => (req, res, next) => {
  // Refuse an obviously oversized upload before reading any of it.
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    return tooLarge(res);
  }

  upload.single("file")(req, res, (error) => {
    if (!error) {
      if (req.file?.originalname) {
        req.file.originalname = fixFilenameEncoding(req.file.originalname);
      }
      return next();
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return tooLarge(res);
      }
      if (error.code === "LIMIT_UNEXPECTED_FILE") {
        return res.status(400).json({
          success: false,
          message: 'Upload exactly one file, in the field named "file".',
        });
      }
      return res
        .status(400)
        .json({ success: false, message: "The upload could not be read." });
    }

    return next(error);
  });
};

export const receiveSingleFile = singleFile(makeUpload(2));
// A payment receipt comes with the transfer details in the same request.
export const receiveReceipt = singleFile(makeUpload(12));
