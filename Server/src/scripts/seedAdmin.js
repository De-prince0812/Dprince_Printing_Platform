import dotenv from "dotenv";
import connectDB from "../config/database.js";
import Business from "../modules/businesses/models/business.model.js";
import User from "../modules/users/models/user.model.js";
import normalizePhone from "../utils/normalizePhone.js";
import { recordAudit } from "../modules/audit/audit.service.js";
import { AUDIT_ACTIONS } from "../modules/audit/auditActions.js";

dotenv.config();

const MIN_ADMIN_PASSWORD_LENGTH = 10;

const seedAdmin = async () => {
  try {
    // 1. Read and validate the input BEFORE touching the database.
    const name = (process.env.ADMIN_NAME || "").trim();
    const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const rawPhone = process.env.ADMIN_PHONE || "";
    const password = process.env.ADMIN_PASSWORD || "";
    const confirm = process.env.ADMIN_PASSWORD_CONFIRM || "";

    if (!name || !email || !rawPhone || !password) {
      throw new Error(
        "ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE and ADMIN_PASSWORD are all required."
      );
    }

    if (!/^\S+@\S+\.\S+$/.test(email)) {
      throw new Error("Please provide a valid email address.");
    }

    const phone = normalizePhone(rawPhone); // throws if invalid

    if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
      throw new Error(
        `Admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`
      );
    }

    if (password !== confirm) {
      throw new Error("The two passwords do not match.");
    }

    // 2. Connect and run the safety checks.
    await connectDB();

    const businesses = await Business.find({ isActive: true });
    if (businesses.length !== 1) {
      throw new Error(
        `Expected exactly one active business, found ${businesses.length}.`
      );
    }
    const business = businesses[0];

    if (await User.exists({ roles: "admin" })) {
      throw new Error("An Admin account already exists. Nothing was created.");
    }

    const duplicate = await User.findOne({ $or: [{ email }, { phone }] });
    if (duplicate) {
      throw new Error("That email or phone number is already in use.");
    }

    // 3. Create the Admin. The model hashes the password on save.
    const admin = await User.create({
      businessId: business._id,
      name,
      email,
      phone,
      password,
      roles: ["admin"],
    });

    // 4. Record the creation in the audit log.

    await recordAudit({
      actor: null, // the setup script, not a logged-in user
      businessId: business._id,
      action: AUDIT_ACTIONS.STAFF_CREATED,
      targetType: "User",
      targetId: admin._id,
      changes: { changes: { roles: ["admin"], email: admin.email } },
      reason: "Initial Admin account created via setup script.",
    });

    console.log("Admin account created successfully: Admin seeding completed.");
    console.log({
      id: admin._id,
      name: admin.name,
      email: admin.email,
      phone: admin.phone,
      roles: admin.roles,
    });

    process.exit(0);
  } catch (error) {
    console.error("Admin seeding failed:", error.message);
    process.exit(1);
  }
};

seedAdmin();