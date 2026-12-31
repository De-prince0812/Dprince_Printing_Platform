import express from "express";

import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";
import { orderLimiter } from "../../../middleware/rateLimiters.js";
import {
  list,
  getOne,
  createDraft,
  updateDraft,
  deleteDraft,
  submit,
  cancel,
  reorder,
  recordWalkIn,
} from "../controllers/order.controller.js";

import { options, assign, start } from "../../orderAssignments/controllers/order-assignment.controller.js";

import { list as listProofs, send as sendProof } from "../../proofs/routes/proof.handlers.js";
import { receiveSingleFile } from "../../files/middleware/upload.middleware.js";
import { uploadLimiter } from "../../../middleware/rateLimiters.js";

import { decide as decideOnProof } from "../../proofs/routes/proof.handlers.js";

import * as quotes from "../../quotations/routes/quotation.handlers.js";

import * as payments from "../../payments/routes/payment.handlers.js";
import { receiveReceipt } from "../../files/middleware/upload.middleware.js";

const router = express.Router();

// Everyone must be signed in. The limiter runs after authenticate so
// it can count requests per person.
router.use(authenticate, orderLimiter);

// The route roles are a first gate; the services check again.
router.get("/", list); // what you see depends on your role
router.post("/", authorizeRoles("customer"), createDraft);

// MUST come before "/:orderId", or "walk-in" would be read as an order id.
router.post("/walk-in", authorizeRoles("secretary", "admin"), recordWalkIn);

router.get("/:orderId", getOne);
router.patch("/:orderId", authorizeRoles("customer"), updateDraft);
router.delete("/:orderId", authorizeRoles("customer"), deleteDraft);

router.post("/:orderId/submit", authorizeRoles("customer"), submit);
router.post("/:orderId/cancel", cancel); // the workflow table decides who may
router.post("/:orderId/reorder", authorizeRoles("customer"), reorder);

router.get("/:orderId/assignments", authorizeRoles("secretary", "admin"), options);
router.post("/:orderId/assignments", authorizeRoles("secretary", "admin"), assign);
router.post("/:orderId/start-design", authorizeRoles("designer", "admin"), start);

router.get("/:orderId/proofs", authorizeRoles("customer", "secretary", "designer", "admin"), listProofs);
router.post("/:orderId/proofs", authorizeRoles("designer", "admin"), uploadLimiter, receiveSingleFile, sendProof);

router.post("/:orderId/proofs/:proofId/decision", authorizeRoles("customer", "secretary"), decideOnProof);

const quoteStaff = authorizeRoles("secretary", "admin");
const quoteDeciders = authorizeRoles("customer", "secretary");

router.get("/:orderId/quotations", authorizeRoles("customer", "secretary", "admin"), quotes.history);
router.post("/:orderId/quotations", quoteStaff, quotes.send);
router.post("/:orderId/quotations/withdraw", quoteStaff, quotes.withdraw);
router.post("/:orderId/quotations/return-to-design", quoteStaff, quotes.returnToDesign);
router.post("/:orderId/quotations/:version/decision", quoteDeciders, quotes.decide);

router.get("/:orderId/payments", authorizeRoles("customer", "secretary", "admin"), payments.list);
router.post("/:orderId/payments", authorizeRoles("customer", "secretary"), uploadLimiter, receiveReceipt, payments.submit);

export default router;