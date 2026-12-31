import BankAccount from "../models/bank-account.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { OrderRuleError } from "../../orders/order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../../orders/order-permissions.js";

const fail = (message, status = 400) => new OrderRuleError(message, "BANK_ACCOUNT_INVALID", status);

const show = (a) => ({
  id: String(a._id), bankName: a.bankName, accountName: a.accountName,
  accountNumber: a.accountNumber, isActive: a.isActive, isDefault: a.isDefault,
});

// Everyone sees active accounts; only the Admin sees switched-off ones.
export const listAccounts = async ({ actor }) => {
  const filter = { businessId: actor.businessId };
  if (!normalizeRoles(actor.roles).includes("admin")) filter.isActive = true;
  return (await BankAccount.find(filter).sort({ isDefault: -1, createdAt: 1 }).lean()).map(show);
};

export const saveAccount = async ({ actor, accountId, input = {} }) => {
  if (!normalizeRoles(actor.roles).includes("admin")) throw fail("Only the Admin manages bank accounts.", 403);
  if (accountId && !looksLikeObjectId(accountId)) throw fail("Account not found.", 404);

  try {
    return await runInTransaction(async (session) => {
      const account = accountId
        ? await BankAccount.findOne({ _id: accountId, businessId: actor.businessId }).session(session)
        : new BankAccount({ businessId: actor.businessId });
      if (!account) throw fail("Account not found.", 404);
      for (const key of ["bankName", "accountName", "accountNumber", "isActive", "isDefault"]) {
        if (input[key] !== undefined) account[key] = input[key];
      }
      if (!account.isActive) account.isDefault = false;
      if (account.isDefault) {
        await BankAccount.updateMany(
          { businessId: actor.businessId, _id: { $ne: account._id } }, { isDefault: false }, { session });
      }
      await account.save({ session });
      await recordAudit({
        actor, businessId: actor.businessId, action: AUDIT_ACTIONS.BANK_ACCOUNT_SAVED,
        targetType: "BankAccount", targetId: account._id,
        changes: show(account), reason: "Receiving account saved", session,
      });
      return show(account);
    });
  } catch (error) {
    if (error?.name === "ValidationError" || error?.name === "CastError") {
      throw fail("Enter the bank, account name and a 10-digit account number.");
    }
    if (error?.code === 11000) throw fail("That account is already saved.", 409);
    throw error;
  }
};
