import express from "express";

import { listAuditLogs } from "../controllers/audit.controller.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";

const router = express.Router();

// Admin only. There are deliberately no POST, PUT, PATCH or DELETE routes.
router.get("/", authenticate, authorizeRoles("admin"), listAuditLogs);

export default router;