import mongoose from "mongoose";
import User from "../models/user.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";

const MAX_ADDRESSES = 6;
const LIMITS = { label: 30, street: 200, landmark: 200, city: 80, state: 80 };
const REQUIRED = ["label", "street", "city", "state"];

// An error we choose to show the customer, with its HTTP status.
class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const bad = (res, message) =>
  res.status(400).json({ success: false, message });

const notFound = (res) =>
  res.status(404).json({ success: false, message: "Address not found." });

// Reads ONLY the allowed fields from the request body.
// Anything else the caller sends is ignored.
const readAddressInput = (body, { partial }) => {
  const input = {};

  for (const field of Object.keys(LIMITS)) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "string") {
        return { error: `The ${field} must be text.` };
      }
      input[field] = body[field].trim();
      if (input[field].length > LIMITS[field]) {
        return { error: `The ${field} must be at most ${LIMITS[field]} characters.` };
      }
    }
  }

  if (body.isDefault !== undefined) {
    input.isDefault = body.isDefault === true;
  }

  for (const field of REQUIRED) {
    const missing = partial
      ? input[field] !== undefined && input[field] === ""
      : !input[field];
    if (missing) {
      return { error: `Please provide the ${field}.` };
    }
  }

  return { input };
};

// Exactly one address is the default.
const makeDefault = (user, address) => {
  user.savedAddresses.forEach((item) => {
    item.isDefault = item._id.equals(address._id);
  });
};

const publicAddresses = (user) =>
  user.savedAddresses.map((a) => ({
    id: a._id,
    label: a.label,
    street: a.street,
    landmark: a.landmark,
    city: a.city,
    state: a.state,
    isDefault: a.isDefault,
  }));

// Runs the work inside one transaction: everything is saved, or nothing is.
const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const sendError = (error, res, next) => {
  if (error instanceof RequestError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  return next(error);
};

// One audit entry. It records WHICH address and WHAT KIND of change,
// never the street or landmark text.
const audit = (req, user, session, action, reason, changes) =>
  recordAudit({
    actor: req.user,
    action,
    targetType: "User",
    targetId: user._id,
    changes,
    reason,
    session,
  });

export const listAddresses = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);

    return res.status(200).json({
      success: true,
      message: "Addresses retrieved successfully",
      data: publicAddresses(user),
    });
  } catch (error) {
    next(error);
  }
};

export const addAddress = async (req, res, next) => {
  const { error, input } = readAddressInput(req.body ?? {}, { partial: false });
  if (error) return bad(res, error);

  try {
    const user = await runInTransaction(async (session) => {
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw new RequestError("User account not found.", 404);

      if (user.savedAddresses.length >= MAX_ADDRESSES) {
        throw new RequestError(`You can save up to ${MAX_ADDRESSES} addresses.`);
      }

      const isFirst = user.savedAddresses.length === 0;

      user.savedAddresses.push({
        ...input,
        isDefault: isFirst || input.isDefault === true,
      });

      const added = user.savedAddresses[user.savedAddresses.length - 1];
      if (added.isDefault) makeDefault(user, added);

      await user.save({ session });

      await audit(
        req,
        user,
        session,
        AUDIT_ACTIONS.CUSTOMER_ADDRESS_ADDED,
        "Customer added a saved address",
        {
          addressId: String(added._id),
          label: added.label,
          city: added.city,
          state: added.state,
          isDefault: added.isDefault,
        }
      );

      return user;
    });

    return res.status(201).json({
      success: true,
      message: "Address added successfully",
      data: publicAddresses(user),
    });
  } catch (err) {
    return sendError(err, res, next);
  }
};

export const updateAddress = async (req, res, next) => {
  const { addressId } = req.params;
  if (!mongoose.isValidObjectId(addressId)) return notFound(res);

  const { error, input } = readAddressInput(req.body ?? {}, { partial: true });
  if (error) return bad(res, error);

  try {
    const outcome = await runInTransaction(async (session) => {
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw new RequestError("User account not found.", 404);

      const address = user.savedAddresses.id(addressId);
      if (!address) throw new RequestError("Address not found.", 404);

      const { isDefault, ...fields } = input;

      // Which fields really change?
      const changedFields = Object.keys(fields).filter(
        (key) => fields[key] !== address[key]
      );
      const previousLabel = address.label;
      const makesDefault = isDefault === true && !address.isDefault;
      const previousDefault = user.savedAddresses.find((a) => a.isDefault);

      // Nothing to change: save nothing, record nothing.
      if (changedFields.length === 0 && !makesDefault) {
        return { user, changed: false };
      }

      if (changedFields.length > 0) address.set(fields);
      if (makesDefault) makeDefault(user, address);

      await user.save({ session });

      if (changedFields.length > 0) {
        await audit(
          req,
          user,
          session,
          AUDIT_ACTIONS.CUSTOMER_ADDRESS_UPDATED,
          "Customer updated a saved address",
          {
            addressId: String(address._id),
            label: address.label,
            changedFields, // field NAMES only, never the new text
            ...(changedFields.includes("label") ? { previousLabel } : {}),
          }
        );
      }

      if (makesDefault) {
        await audit(
          req,
          user,
          session,
          AUDIT_ACTIONS.CUSTOMER_ADDRESS_DEFAULT_CHANGED,
          "Customer changed their default address",
          {
            addressId: String(address._id),
            label: address.label,
            previousDefaultAddressId: previousDefault
              ? String(previousDefault._id)
              : null,
            previousDefaultLabel: previousDefault ? previousDefault.label : null,
          }
        );
      }

      return { user, changed: true };
    });

    return res.status(200).json({
      success: true,
      message: outcome.changed ? "Address updated successfully" : "No changes made",
      data: publicAddresses(outcome.user),
    });
  } catch (err) {
    return sendError(err, res, next);
  }
};

export const deleteAddress = async (req, res, next) => {
  const { addressId } = req.params;
  if (!mongoose.isValidObjectId(addressId)) return notFound(res);

  try {
    const user = await runInTransaction(async (session) => {
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw new RequestError("User account not found.", 404);

      const address = user.savedAddresses.id(addressId);
      if (!address) throw new RequestError("Address not found.", 404);

      const snapshot = {
        addressId: String(address._id),
        label: address.label,
        city: address.city,
        state: address.state,
        wasDefault: address.isDefault,
      };

      user.savedAddresses.pull(addressId);

      // Keep one default if any addresses remain.
      let newDefault = null;
      if (snapshot.wasDefault && user.savedAddresses.length > 0) {
        newDefault = user.savedAddresses[0];
        newDefault.isDefault = true;
      }

      await user.save({ session });

      await audit(
        req,
        user,
        session,
        AUDIT_ACTIONS.CUSTOMER_ADDRESS_DELETED,
        "Customer deleted a saved address",
        {
          ...snapshot,
          ...(newDefault
            ? {
                newDefaultAddressId: String(newDefault._id),
                newDefaultLabel: newDefault.label,
              }
            : {}),
        }
      );

      return user;
    });

    return res.status(200).json({
      success: true,
      message: "Address deleted successfully",
      data: publicAddresses(user),
    });
  } catch (err) {
    return sendError(err, res, next);
  }
};