import multer from "multer";

export const MAX_UPLOAD_BYTES = 10_000_000;
export const TOO_LARGE_MESSAGE =
  "The file is larger than 10 MB (10,000,000 bytes).";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    // One byte of headroom, so our own check can apply the exact rule
    // (more than 10,000,000 bytes is too large).
    fileSize: MAX_UPLOAD_BYTES + 1,
    files: 1,
    fields: 2,
    parts: 3,
    fieldSize: 1024,
  },
});

export const receiveSingleFile = (req, res, next) => {
  upload.single("file")(req, res, (error) => {
    if (!error) return next();

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ 
          success: false, 
          message: TOO_LARGE_MESSAGE
         });
      }
      if (error.code === "LIMIT_UNEXPECTED_FILE") {
        return res.status(400).json({
          success: false,
          message: 'Upload exactly one file, in the field named "file".',
        });
      }
      return res
        .status(400)
        .json({ 
          success: false, 
          message: "The upload could not be read."
        });
    }

    return next(error);
  });
};