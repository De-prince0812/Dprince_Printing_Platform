import express from "express";

import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";
import { handleRequestError } from "../../../utils/transaction.js";
import { createCustomerAccount } from "../services/customer-account.service.js";

const router = express.Router();
router.use(authenticate, authorizeRoles("secretary", "admin"));

router.post("/", async (req, res, next) => {
  try {
    const { customer, temporaryPassword } = await createCustomerAccount({ actor: req.user, input: req.body });
    res.set("Cache-Control", "no-store"); // the password is shown once
    res.status(201).json({ success: true, message: "Customer account created.", data: customer, temporaryPassword });
  } catch (error) {
    handleRequestError(error, res, next, {
      duplicateMessage: "That email or phone number is already in use.",
    });
  }
});

export default router;
