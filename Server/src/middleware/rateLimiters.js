import { rateLimit } from "express-rate-limit";

// Rate limiter for login attempts to prevent brute-force attacks
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 10, // attempts per IP in that window
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Please try again in 15 minutes.",
  },
});

// Rate limiter for password reset attempts to prevent abuse
export const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6, // failed attempts per customer in that window
  skipSuccessfulRequests: true, // only failures count
  keyGenerator: (req) => String(req.user?.id ?? "anonymous"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Please try again in 15 minutes.",
  },
});

// Rate limiter for file uploads to prevent abuse
export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30, // uploads per customer in that window
  keyGenerator: (req) => String(req.user?.id ?? "anonymous"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many uploads. Please try again in a few minutes.",
  },
});


// Limits order requests per signed-in customer or staff member.
export const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300, // order requests per person in that window
  keyGenerator: (req) => String(req.user?.id ?? "anonymous"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests. Please try again in a few minutes.",
  },
});

