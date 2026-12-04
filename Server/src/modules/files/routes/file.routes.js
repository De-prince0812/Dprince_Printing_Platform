import express from "express";

import {
  approveFileDeletion,
  retryDeletion,
  getFileDeletion,
  listFileDeletions,
  
} from "../controllers/file-deletion.controller.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";

const router = express.Router();

// Admin only. Every route in this file.
router.use(authenticate, authorizeRoles("admin"));

router.get("/deletions", listFileDeletions);
router.get("/:fileId/deletion", getFileDeletion);
router.post("/:fileId/deletion", approveFileDeletion);
router.post("/:fileId/deletion/retry", retryDeletion);

export default router;