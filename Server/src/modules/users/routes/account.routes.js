import express from "express";

import {
  listAddresses,
  addAddress,
  updateAddress,
  deleteAddress,
} from "../controllers/address.controller.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";
import { updateProfile, changePassword } from "../controllers/profile.controller.js";
import { passwordLimiter } from "../../../middleware/rateLimiters.js";

const router = express.Router();

// Every route in this file needs a logged-in customer.
router.use(authenticate, authorizeRoles("customer"));

router.get("/addresses", listAddresses);
router.post("/addresses", addAddress);
router.patch("/addresses/:addressId", updateAddress);
router.delete("/addresses/:addressId", deleteAddress);
router.patch("/profile", updateProfile);
router.patch("/password", passwordLimiter, changePassword);

export default router;