
import jwt from "jsonwebtoken";
import User from "../modules/users/models/user.model.js";

// While a temporary password is in use, only these requests are allowed.
const PASSWORD_CHANGE_ALLOWED = new Set([
  "GET /api/auth/me",
  "PATCH /api/account/password",
]);

const authenticate = async (req, res, next) => {
  try {
    // 1. Read the JWT from the HTTP-only cookie
    const token = req.cookies?.dprince_token;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required. Please log in.",
      });
    }

    // 2. Verify that the token is valid
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 3. Find the user using the ID stored in the token
    const user = await User.findById(decoded.sub);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User account not found. Please log in again.",
      });
    }

    // 4. Check whether the account is active
    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your account is currently inactive.",
      });
    }

    // 5. Attach the authenticated user to the request
    req.user = {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      roles: user.roles,
      businessId: user.businessId,
      mustChangePassword: user.mustChangePassword === true,
    };

    if (req.user.mustChangePassword) {
      const route = `${req.method} ${req.baseUrl}${req.path}`;
      if (!PASSWORD_CHANGE_ALLOWED.has(route)) {
        return res.status(403).json({
          success: false,
          code: "PASSWORD_CHANGE_REQUIRED",
          message: "You must change your temporary password before continuing to the next action.",
        });
      }
    }

    // 6. Continue to the requested route
    next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session. Please log in again.",
      });
    }

    next(error);
  }
};

export default authenticate;
