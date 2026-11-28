const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

const verifyOrigin = (req, res, next) => {
  // Requests that only read data cannot change anything.
  if (SAFE_METHODS.includes(req.method)) {
    return next();
  }

  const origin = req.get("Origin");

  // Tools like HTTPie send no Origin; browsers always send one
  // on cross-site change requests.
  if (!origin) {
    return next();
  }

  // Remove a trailing slash so "http://localhost:3000/" still matches.
  const allowedOrigin = (
    process.env.CLIENT_URL || "http://localhost:3000"
  ).replace(/\/$/, "");

  if (origin === allowedOrigin) {
    return next();
  }

  return res.status(403).json({
    success: false,
    message: "Request blocked: origin not allowed.",
  });
};

export default verifyOrigin;