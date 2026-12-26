import mongoose from "mongoose";
import User from "../models/user.model.js";
import normalizePhone from "../../../utils/normalizePhone.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { createNotification } from "../../notifications/notification.service.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";

const MIN_NAME = 2;
const MAX_NAME = 80;
const MIN_PASSWORD = 8;
const MAX_PASSWORD_BYTES = 72;

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const bad = (res, message) =>
  res.status(400).json({ success: false, message });

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  roles: user.roles,
  businessId: user.businessId,
  mustChangePassword: user.mustChangePassword === true,
});

export const updateProfile = async (req, res, next) => {
  const body = req.body ?? {};
  let newName;
  let newPhone;

  if (body.name !== undefined) {
    if (typeof body.name !== "string") {
      return bad(res, "The name must be text.");
    }

    newName = body.name.trim();

    if (newName.length < MIN_NAME || newName.length > MAX_NAME) {
      return bad(
        res,
        `The name must be between ${MIN_NAME} and ${MAX_NAME} characters.`
      );
    }
  }

  if (body.phone !== undefined) {
    if (typeof body.phone !== "string") {
      return bad(res, "The phone number must be text.");
    }

    try {
      newPhone = normalizePhone(body.phone);
    } catch (error) {
      return bad(res, error.message);
    }
  }

  if (newName === undefined && newPhone === undefined) {
    return bad(res, "Please provide a name or a phone number to update.");
  }

  const session = await mongoose.startSession();
  let outcome;

  try {
    await session.withTransaction(async () => {
      const user = await User.findById(req.user.id).session(session);

      if (!user) {
        throw new RequestError("User account not found.", 404);
      }

      const changes = {};

      if (newName !== undefined && newName !== user.name) {
        changes.name = { from: user.name, to: newName };
      }

      if (newPhone !== undefined && newPhone !== user.phone) {
        changes.phone = { from: user.phone, to: newPhone };
      }

      if (Object.keys(changes).length === 0) {
        outcome = { user, changed: false };
        return;
      }

      if (changes.phone) {
        const taken = await User.exists({
          phone: newPhone,
          _id: { $ne: user._id },
        }).session(session);

        if (taken) {
          throw new RequestError("That phone number is already in use.", 409);
        }
      }

      if (changes.name) user.name = newName;
      if (changes.phone) user.phone = newPhone;

      await user.save({ session });

      await recordAudit({
        actor: req.user,
        action: AUDIT_ACTIONS.CUSTOMER_PROFILE_UPDATED,
        targetType: "User",
        targetId: user._id,
        changes,
        reason: "Customer updated their own profile",
        session,
      });

      if (changes.phone) {
        await createNotification({
          userId: user._id,
          businessId: user.businessId,
          type: NOTIFICATION_TYPES.PHONE_CHANGED,
          title: "Phone number changed",
          message:
            "The phone number on your account was changed. If this was not you, please contact us immediately.",
          session,
        });
      }

      outcome = { user, changed: true };
    });
  } catch (error) {
    if (error instanceof RequestError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "That phone number is already in use.",
      });
    }

    return next(error);
  } finally {
    await session.endSession();
  }

  return res.status(200).json({
    success: true,
    message: outcome.changed ? "Profile updated successfully" : "No changes made",
    data: publicUser(outcome.user),
  });
};

export const changePassword = async (req, res, next) => {
  const { currentPassword, newPassword } = req.body ?? {};

  if (
    typeof currentPassword !== "string" ||
    typeof newPassword !== "string" ||
    !currentPassword ||
    !newPassword
  ) {
    return bad(
      res,
      "Please provide your current password and a new password."
    );
  }

  if (newPassword.length < MIN_PASSWORD) {
    return bad(
      res,
      `Your new password must contain at least ${MIN_PASSWORD} characters.`
    );
  }

  if (Buffer.byteLength(newPassword, "utf8") > MAX_PASSWORD_BYTES) {
    return bad(
      res,
      `Your new password must not exceed ${MAX_PASSWORD_BYTES} bytes.`
    );
  }

  if (newPassword === currentPassword) {
    return bad(
      res,
      "Your new password must be different from your current one."
    );
  }

  const session = await mongoose.startSession();
  let updatedUser;

  try {
    await session.withTransaction(async () => {
      const user = await User.findById(req.user.id)
        .select("+password")
        .session(session);

      if (!user) {
        throw new RequestError("User account not found.", 404);
      }

      const matches = await user.comparePassword(currentPassword);

      if (!matches) {
        throw new RequestError("Your current password is incorrect.");
      }

      const isCustomer = user.roles.includes("customer");

      user.password = newPassword;
      user.mustChangePassword = false;

      // The User model's pre-save hook hashes the new password.
      await user.save({ session });

      await recordAudit({
        actor: req.user,
        action: isCustomer
          ? AUDIT_ACTIONS.CUSTOMER_PASSWORD_CHANGED
          : AUDIT_ACTIONS.STAFF_PASSWORD_CHANGED,
        targetType: "User",
        targetId: user._id,
        reason: isCustomer
          ? "Customer changed their own password"
          : "Staff member changed their own password",
        session,
      });

      await createNotification({
        userId: user._id,
        businessId: user.businessId,
        type: NOTIFICATION_TYPES.PASSWORD_CHANGED,
        title: "Password changed",
        message:
          "The password on your account was changed. If this was not you, please contact us immediately.",
        session,
      });

      updatedUser = publicUser(user);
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
    message: "Password changed successfully",
    data: updatedUser,
  });
};