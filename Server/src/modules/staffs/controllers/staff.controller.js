import crypto from "node:crypto";
import mongoose from "mongoose";
import User from "../../users/models/user.model.js";
import normalizePhone from "../../../utils/normalizePhone.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { STAFF_ROLES } from "../staffRoles.js";

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

// No look-alike characters (0/O, 1/l/I).
const PASSWORD_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

const generateTemporaryPassword = (length = 14) =>
  Array.from(
    { length },
    () => PASSWORD_ALPHABET[crypto.randomInt(PASSWORD_ALPHABET.length)]
  ).join("");

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const bad = (res, message) =>
  res.status(400).json({ success: false, message });

const publicStaff = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  roles: user.roles,
  isActive: user.isActive,
  mustChangePassword: user.mustChangePassword === true,
  createdAt: user.createdAt,
});

// Reads ONLY the fields we allow. Anything else is ignored.
const readCreateInput = (body) => {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2 || name.length > 80) {
    return { error: "The name must be between 2 and 80 characters." };
  }

  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_PATTERN.test(email)) {
    return { error: "Please provide a valid email address." };
  }

  let phone;
  try {
    phone = normalizePhone(typeof body.phone === "string" ? body.phone : "");
  } catch (error) {
    return { error: error.message };
  }

  if (!Array.isArray(body.roles) || body.roles.length === 0) {
    return { error: "Please choose at least one role." };
  }
  const roles = [...new Set(body.roles)];
  if (!roles.every((role) => STAFF_ROLES.includes(role))) {
    return { error: `Roles must be from: ${STAFF_ROLES.join(", ")}.` };
  }

  return { input: { name, email, phone, roles } };
};

export const listStaff = async (req, res, next) => {
  try {
    const staff = await User.find({
      businessId: req.user.businessId,
      // Has a staff role, and is neither a customer nor an Admin.
      roles: { $in: STAFF_ROLES, $nin: ["customer", "admin"] },
    })
      .sort({ createdAt: -1 })
      .limit(100);

    return res.status(200).json({
      success: true,
      message: "Staff retrieved successfully",
      data: staff.map(publicStaff),
    });
  } catch (error) {
    next(error);
  }
};

export const createStaff = async (req, res, next) => {
  const { error, input } = readCreateInput(req.body ?? {});
  if (error) return bad(res, error);

  const temporaryPassword = generateTemporaryPassword();
  const session = await mongoose.startSession();
  let created;

  try {
    await session.withTransaction(async () => {
      const duplicate = await User.exists({
        $or: [{ email: input.email }, { phone: input.phone }],
      }).session(session);
      if (duplicate) {
        throw new RequestError("That email or phone number is already in use.", 409);
      }

      const [staff] = await User.create(
        [
          {
            businessId: req.user.businessId,
            name: input.name,
            email: input.email,
            phone: input.phone,
            password: temporaryPassword, // the model hashes it on save
            roles: input.roles,
            mustChangePassword: true,
          },
        ],
        { session }
      );

      // The audit entry records who and which roles, never any password.
      await recordAudit({
        actor: req.user,
        action: AUDIT_ACTIONS.STAFF_CREATED,
        targetType: "User",
        targetId: staff._id,
        changes: { email: input.email, roles: input.roles },
        reason: "Admin created a staff account",
        session,
      });

      created = staff;
    });
  } catch (err) {
    if (err instanceof RequestError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    // Two requests with the same email or phone at the same moment.
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "That email or phone number is already in use.",
      });
    }
    return next(err);
  } finally {
    await session.endSession();
  }

  // The password is shown once, so no browser or proxy may keep a copy.
  res.set("Cache-Control", "no-store");

  return res.status(201).json({
    success: true,
    message:
      "Staff account created. Give the temporary password to the staff member now; it will not be shown again.",
    data: publicStaff(created),
    temporaryPassword,
  });
};

export const changeStaffRoles = async (req, res, next) => {
  const { staffId } = req.params;

  // Validate the roles supplied by the Admin.
  if (!Array.isArray(req.body?.roles) || req.body.roles.length === 0) {
    return bad(res, "Please choose at least one role.");
  }

  // Remove duplicate roles.
  const roles = [...new Set(req.body.roles)];

  // Only the approved staff roles are allowed.
  if (!roles.every(
    (role) => typeof role === "string" && STAFF_ROLES.includes(role)
  )) {
    return bad(
      res,
      `Roles must be from: ${STAFF_ROLES.join(", ")}.`
    );
  }

  // Prevent the Admin from changing their own roles.
  if (String(staffId) === String(req.user.id)) {
    return res.status(403).json({
      success: false,
      message: "You cannot change your own roles through staff management.",
    });
  }

  const session = await mongoose.startSession();
  let updatedStaff;

  try {
    await session.withTransaction(async () => {
      // Find only a staff account belonging to this Admin's business.
      const staff = await User.findOne({
        _id: staffId,
        businessId: req.user.businessId,
        roles: {
          $in: STAFF_ROLES,
          $nin: ["customer", "admin"],
        },
      }).session(session);

      if (!staff) {
        throw new RequestError("Staff account not found.", 404);
      }

      const previousRoles = [...staff.roles];

      // Compare role sets, so changing only their order isn't an update.
      const previousSorted = [...previousRoles].sort();
      const newSorted = [...roles].sort();

      const hasChanged =
        previousSorted.length !== newSorted.length ||
        previousSorted.some((role, index) => role !== newSorted[index]);

      if (!hasChanged) {
        updatedStaff = staff;
        return;
      }

      // Save the new roles.
      staff.roles = roles;
      await staff.save({ session });

      // Record the old and new roles in the same transaction.
      await recordAudit({
        actor: req.user,
        action: AUDIT_ACTIONS.STAFF_ROLES_CHANGED,
        targetType: "User",
        targetId: staff._id,
        changes: {
          roles: {
            from: previousRoles,
            to: roles,
          },
        },
        reason: "Admin changed staff roles",
        session,
      });

      updatedStaff = staff;
    });
  } catch (error) {
    if (error instanceof RequestError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  } finally {
    await session.endSession();
  }

  return res.status(200).json({
    success: true,
    message: "Staff roles updated successfully.",
    data: publicStaff(updatedStaff),
  });
};

export const deactivateStaff = async (req, res, next) => {
  const { staffId } = req.params;

  // A reason is mandatory.
  const reason =
    typeof req.body?.reason === "string" ? req.body.reason.trim() : "";

  if (!reason) {
    return bad(res, "Please provide a reason for deactivating this staff account.");
  }

  if (reason.length > 500) {
    return bad(res, "The reason must not exceed 500 characters.");
  }

  // Admin cannot deactivate their own account.
  if (String(staffId) === String(req.user.id)) {
    return res.status(403).json({
      success: false,
      message: "You cannot deactivate your own account.",
    });
  }

  if (!mongoose.isValidObjectId(staffId)) {
    return bad(res, "Invalid staff account ID.");
  }

  const session = await mongoose.startSession();

  try {
    let updatedStaff;

    await session.withTransaction(async () => {
      const staff = await User.findOne({
        _id: staffId,
        businessId: req.user.businessId,
        roles: { $in: STAFF_ROLES, $nin: ["customer", "admin"] },
      }).session(session);

      if (!staff) {
        throw new RequestError("Staff account not found.", 404);
      }

      if (!staff.isActive) {
        throw new RequestError("This staff account is already inactive.", 409);
      }

      const previousStatus = staff.isActive;

      staff.isActive = false;
      await staff.save({ session });

      await recordAudit({
        actor: req.user,
        action: AUDIT_ACTIONS.STAFF_DEACTIVATED,
        targetType: "User",
        targetId: staff._id,
        changes: {
          isActive: {
            from: previousStatus,
            to: false,
          },
        },
        reason,
        session,
      });

      updatedStaff = staff;
    });

    return res.status(200).json({
      success: true,
      message: "Staff account deactivated successfully.",
      data: publicStaff(updatedStaff),
    });
  } catch (error) {
    if (error instanceof RequestError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  } finally {
    await session.endSession();
  }
};


export const reactivateStaff = async (req, res, next) => {
  const { staffId } = req.params;

  const reason =
    typeof req.body?.reason === "string" ? req.body.reason.trim() : "";

  if (!reason) {
    return bad(res, "Please provide a reason for reactivating this staff account.");
  }

  if (reason.length > 200) {
    return bad(res, "The reason must not exceed 200 characters.");
  }

  if (String(staffId) === String(req.user.id)) {
    return res.status(403).json({
      success: false,
      message: "You cannot reactivate your own account.",
    });
  }

  if (!mongoose.isValidObjectId(staffId)) {
    return bad(res, "Invalid staff account ID.");
  }

  const session = await mongoose.startSession();

  try {
    let updatedStaff;

    await session.withTransaction(async () => {
      const staff = await User.findOne({
        _id: staffId,
        businessId: req.user.businessId,
        roles: { $in: STAFF_ROLES, $nin: ["customer", "admin"] },
      }).session(session);

      if (!staff) {
        throw new RequestError("Staff account not found.", 404);
      }

      if (staff.isActive) {
        throw new RequestError("This staff account is already active.", 409);
      }

      const previousStatus = staff.isActive;

      staff.isActive = true;
      await staff.save({ session });

      await recordAudit({
        actor: req.user,
        action: AUDIT_ACTIONS.STAFF_REACTIVATED,
        targetType: "User",
        targetId: staff._id,
        changes: {
          isActive: {
            from: previousStatus,
            to: true,
          },
        },
        reason,
        session,
      });

      updatedStaff = staff;
    });

    return res.status(200).json({
      success: true,
      message: "Staff account reactivated successfully.",
      data: publicStaff(updatedStaff),
    });
  } catch (error) {
    if (error instanceof RequestError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  } finally {
    await session.endSession();
  }
};

