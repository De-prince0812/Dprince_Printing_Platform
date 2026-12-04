import express from "express";

import {
  uploadFile,
  listFiles,
  getFile,
  downloadFile,
} from "../controllers/file.controller.js";
import { receiveSingleFile } from "../middleware/upload.middleware.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";
import { uploadLimiter } from "../../../middleware/rateLimiters.js";

const router = express.Router();

router.use(authenticate);

// Customers upload. The limiter runs before the body is read.
router.post("/", authorizeRoles("customer"), uploadLimiter, receiveSingleFile, uploadFile);

// Listing: customers (their own), the Secretary (customer uploads and
// receipts) and the Admin. Designers and Operators join when order
// assignments exist.
router.get("/", authorizeRoles("customer", "secretary", "admin"), listFiles);

// Viewing and downloading: the central rules decide each file. Riders are
// refused at the door.
const mayOpenFiles = authorizeRoles("customer", "secretary", "designer", "operator", "admin");
router.get("/:fileId/download", mayOpenFiles, downloadFile);
router.get("/:fileId", mayOpenFiles, getFile);

export default router;