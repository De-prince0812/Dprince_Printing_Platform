import express from "express";

import { uploadFile, listFiles, getFile, downloadFile } from "../controllers/file.controller.js";
import { receiveSingleFile } from "../middleware/upload.middleware.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";
import { uploadLimiter } from "../../../middleware/rateLimiters.js";

const router = express.Router();

router.use(authenticate);

// Customers upload. The limiter runs before the body is read.
router.post("/", authorizeRoles("customer"), uploadLimiter, receiveSingleFile, uploadFile);

// Customers see their own files, the Admin sees all of them.
router.get("/", authorizeRoles("customer", "admin"), listFiles);
router.get("/:fileId", authorizeRoles("customer", "admin"), getFile);
router.get("/:fileId/download", authorizeRoles("customer", "admin"), downloadFile);

export default router;