import mongoose from "mongoose";
import User from "../models/user.model.js";

const MAX_ADDRESSES = 6;
const LIMITS = { label: 30, street: 200, landmark: 200, city: 80, state: 80 };
const REQUIRED = ["street", "city", "state"];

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

const notFound = (res) =>
  res.status(404).json({ success: false, message: "Address not found." });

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
  try {
    const { error, input } = readAddressInput(req.body ?? {}, { partial: false });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const user = await User.findById(req.user.id);

    if (user.savedAddresses.length >= MAX_ADDRESSES) {
      return res.status(400).json({
        success: false,
        message: `You can save up to ${MAX_ADDRESSES} addresses.`,
      });
    }

    const isFirst = user.savedAddresses.length === 0;

    user.savedAddresses.push({
      ...input,
      isDefault: isFirst || input.isDefault === true,
    });

    const added = user.savedAddresses[user.savedAddresses.length - 1];
    if (added.isDefault) {
      makeDefault(user, added);
    }

    await user.save();

    return res.status(201).json({
      success: true,
      message: "Address added successfully",
      data: publicAddresses(user),
    });
  } catch (error) {
    next(error);
  }
};

export const updateAddress = async (req, res, next) => {
  try {
    const { addressId } = req.params;
    if (!mongoose.isValidObjectId(addressId)) {
      return notFound(res);
    }

    const { error, input } = readAddressInput(req.body ?? {}, { partial: true });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const user = await User.findById(req.user.id);
    const address = user.savedAddresses.id(addressId);
    if (!address) {
      return notFound(res);
    }

    const { isDefault, ...fields } = input;
    address.set(fields);

    // Only "make default" has an effect. To change the default,
    // mark a different address as default.
    if (isDefault === true) {
      makeDefault(user, address);
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Address updated successfully",
      data: publicAddresses(user),
    });
  } catch (error) {
    next(error);
  }
};

export const deleteAddress = async (req, res, next) => {
  try {
    const { addressId } = req.params;
    if (!mongoose.isValidObjectId(addressId)) {
      return notFound(res);
    }

    const user = await User.findById(req.user.id);
    const address = user.savedAddresses.id(addressId);
    if (!address) {
      return notFound(res);
    }

    const wasDefault = address.isDefault;
    user.savedAddresses.pull(addressId);

    // Keep one default if any addresses remain.
    if (wasDefault && user.savedAddresses.length > 0) {
      user.savedAddresses[0].isDefault = true;
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Address deleted successfully",
      data: publicAddresses(user),
    });
  } catch (error) {
    next(error);
  }
};