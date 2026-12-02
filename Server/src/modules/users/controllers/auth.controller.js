
import User from "../models/user.model.js";
import Business from "../../businesses/models/business.model.js";
import normalizePhone from "../../../utils/normalizePhone.js";
import jwt from "jsonwebtoken";


// Define a constant for the cookie name
const COOKIE_NAME = "dprince_token";

const getBaseCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});


// User registration controller
export const registerCustomer = async (req, res, next) => {
  try {
    const { name, email, phone, password } = req.body;

    // 1. Check required fields
    if (!name || !email || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email, phone and password are required",
      });
    }

    // 2. Normalize email
    const normalizedEmail = email.trim().toLowerCase();

    // 3. Validate email format
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address",
      });
    }

    // 4. Validate password
    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters",
      });
    }

    // 5. Normalize phone number
    let normalizedPhone;

    try {
      normalizedPhone = normalizePhone(phone);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    // 6. Check for existing email or phone
    const existingUser = await User.findOne({
      $or: [
        { email: normalizedEmail },
        { phone: normalizedPhone },
      ],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email or phone number already exists",
      });
    }

    // 7. Find the DPrince business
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

    // 8. Create the customer account
    const customer = await User.create({
      businessId: business._id,
      name: name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      password,
      roles: ["customer"],
    });

    // 9. Send a safe response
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
      },
    });
  } catch (error) {
    // Handle duplicate database indexes, including simultaneous requests
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email or phone number already exists",
      });
    }

    next(error);
  }
};



// User login controller
export const loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // 1. Validate required fields
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        mustChangePassword: user.mustChangePassword === true,
        message: "Email and password are required",
        
      });
    }

    // 2. Normalize email
    const normalizedEmail = email.trim().toLowerCase();

    // 3. Find user and explicitly retrieve the hidden password
    const user = await User.findOne({
      email: normalizedEmail,
    }).select("+password");

    // 4. Check credentials
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // 5. Check account status
    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your account is currently inactive",
      });
    }

    // 6. Generate JWT
    const token = jwt.sign(
      {
        sub: user._id.toString(),
      },
      process.env.JWT_SECRET,
      {
        expiresIn: process.env.JWT_EXPIRES_IN || "3d",
      }
    );

    // 7. Store JWT in an HTTP-only cookie
    res.cookie("dprince_token", token, {
      ...getBaseCookieOptions(),
      maxAge: 3 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    // 8. Return safe user information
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
      },
    });
  } catch (error) {
    next(error);
  }
};


// Controller to retrieve the currently authenticated user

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


// Controller to log out the user by clearing the authentication cookie
export const logoutUser = (req, res) => {
  res.clearCookie(COOKIE_NAME, getBaseCookieOptions());

  return res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
};
