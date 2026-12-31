import express from "express";

import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";
import { orderLimiter } from "../../../middleware/rateLimiters.js";
import { listAccounts, saveAccount } from "../services/bank-account.service.js";
import { sendError } from "./payment.handlers.js";

const router = express.Router();
router.use(authenticate, orderLimiter);

const handle = (code, work) => async (req, res, next) => {
  try {
    const data = await work({ actor: req.user, accountId: req.params.accountId, input: req.body ?? {} });
    res.status(code).json({ success: true, message: "Done.", data });
  } catch (error) {
    sendError(error, res, next);
  }
};

router.get("/", authorizeRoles("customer", "secretary", "admin"), handle(200, listAccounts));
router.post("/", authorizeRoles("admin"), handle(201, saveAccount));
router.patch("/:accountId", authorizeRoles("admin"), handle(200, saveAccount));

export default router;
