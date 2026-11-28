import express from "express";
import { 
    registerCustomer, 
    loginUser,
    getCurrentUser,
 } from "../controllers/auth.controller.js";

 import authenticate from "../../../middleware/authenticate.js";

const router = express.Router();

// Public routes for user registration and login
router.post("/register", registerCustomer);
router.post("/login", loginUser);

// Protected route to get the current authenticated user's information
router.get("/me", authenticate, getCurrentUser);

export default router;