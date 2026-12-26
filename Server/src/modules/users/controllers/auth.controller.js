import User from "../models/user.model.js";
import Business from "../../businesses/models/business.model.js";
import normalizePhone from "../../../utils/normalizePhone.js";
import jwt from "jsonwebtoken";

const COOKIE_NAME = "dprince_token";

const getBaseCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});

export const registerCustomer = async (req, res, next) => {
  try {
    const { name, email, phone, password } = req.body ?? {};

    if (!name || !email || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email, phone and password are required",
      });
    }

    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof phone !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid registration details",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters",
      });
    }

    let normalizedPhone;

    try {
      normalizedPhone = normalizePhone(phone);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    const existingUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { phone: normalizedPhone }],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email or phone number already exists",
      });
    }

    const business = await Business.findOne({
      slug: "dprince-printing-services",
      isActive: true,
    });

    if (!business) {
      return res.status(500).json({
        success: false,
        message: "DPrince business record was not found",
      });
    }

    const customer = await User.create({
      businessId: business._id,
      name: name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      password,
      roles: ["customer"],
    });

    return res.status(201).json({
      success: true,
      message: "Customer account created successfully",
      data: {
        id: customer._id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        roles: customer.roles,
        businessId: customer.businessId,
        mustChangePassword: false,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email or phone number already exists",
      });
    }

    next(error);
  }
};

export const loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body ?? {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({
      email: normalizedEmail,
    }).select("+password");

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your account is currently inactive",
      });
    }

    const token = jwt.sign(
      { sub: user._id.toString() },
      process.env.JWT_SECRET,
      {
        expiresIn: process.env.JWT_EXPIRES_IN || "3d",
      }
    );

    res.cookie(COOKIE_NAME, token, {
      ...getBaseCookieOptions(),
      maxAge: 3 * 24 * 60 * 60 * 1000,
    });

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        roles: user.roles,
        businessId: user.businessId,
        mustChangePassword: user.mustChangePassword === true,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getCurrentUser = async (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      message: "Authenticated user retrieved successfully",
      data: req.user,
    });
  } catch (error) {
    next(error);
  }
};

export const logoutUser = (req, res) => {
  res.clearCookie(COOKIE_NAME, getBaseCookieOptions());

  return res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
};