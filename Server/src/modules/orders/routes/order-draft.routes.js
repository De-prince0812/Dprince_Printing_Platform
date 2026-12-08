
import express from "express";

import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";

import {
  createDraft,
  updateDraft,
} from "../controllers/order-draft.controller.js";

const router = express.Router();

// Every endpoint in this router requires an authenticated customer.
router.use(authenticate, authorizeRoles("customer"));

// Create a new incomplete or complete draft.
router.post("/", createDraft);

// Edit an existing draft belonging to the logged-in customer.
router.patch("/:orderId", updateDraft);

export default router;
