import crypto from "node:crypto";
import User from "../models/user.model.js";
import normalizePhone from "../../../utils/normalizePhone.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { RequestError, runInTransaction } from "../../../utils/transaction.js";

// No look-alike characters (0/O, 1/l/I).
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const temporary = () =>
  Array.from({ length: 14 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
const text = (value) => (typeof value === "string" ? value.trim() : "");

// The Secretary or Admin opens an account for a walk-in customer.
export const createCustomerAccount = async ({ actor, input = {} }) => {
  if (!actor?.roles?.some((role) => role === "secretary" || role === "admin")) {
    throw new RequestError("Only the Secretary or Admin can create customer accounts.", 403);
  }

  // Only these three fields are read; roles and business are never taken from the request.
  const name = text(input.name);
  const email = text(input.email).toLowerCase();
  if (name.length < 2 || name.length > 80) {
    throw new RequestError("The name must be between 2 and 80 characters.", 400);
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    throw new RequestError("Please provide a valid email address.", 400);
  }
  let phone;
  try {
    phone = normalizePhone(text(input.phone));
  } catch (error) {
    throw new RequestError(error.message, 400);
  }

  const password = temporary();
  const customer = await runInTransaction(async (session) => {
    if (await User.exists({ $or: [{ email }, { phone }] }).session(session)) {
      throw new RequestError("That email or phone number is already in use.", 409);
    }
    const [created] = await User.create(
      [{ businessId: actor.businessId, name, email, phone, password, roles: ["customer"], mustChangePassword: true }],
      { session }
    );
    await recordAudit({
      actor,
      action: AUDIT_ACTIONS.CUSTOMER_ACCOUNT_CREATED,
      targetType: "User",
      targetId: created._id,
      changes: { email },
      reason: "Staff created a customer account",
      session,
    });
    return created;
  });

  return { customer: { id: customer._id, name, email, phone }, temporaryPassword: password };
};
