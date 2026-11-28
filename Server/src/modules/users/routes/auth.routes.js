import express from "express";
import { 
    registerCustomer, 
    loginUser,
    getCurrentUser,
    logoutUser,
 } from "../controllers/auth.controller.js";

 import authenticate from "../../../middleware/authenticate.js";
 import authorizeRoles from "../../../middleware/authorizeRoles.js";

const router = express.Router();

// Public routes for user registration and login
router.post("/register", registerCustomer);
router.post("/login", loginUser);
router.post("/logout", logoutUser);

router.use(authenticate);

// Protected route to get the current authenticated user's information
router.get("/me", authenticate, getCurrentUser);

export default router;