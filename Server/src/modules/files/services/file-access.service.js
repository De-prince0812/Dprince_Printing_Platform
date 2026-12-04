// ONE place that decides who may open which file.
// The default is DENY: a file is reachable only if a rule below allows it.

export const FILE_ACTIONS = Object.freeze({
  VIEW: "view", // see that the file exists and read its details
  DOWNLOAD: "download", // receive the file itself
});

// Until orders and assignments exist, nobody is "assigned" to anything.
// When they exist, replace this with the real lookup.
const noAssignments = async () => false;

// ---------- The rules, in one readable table ----------

// A customer's own files, except internal production files.
const CUSTOMER_OWN_CATEGORIES = new Set([
  "customer_upload",
  "design",
  "proof",
  "approved_proof",
  "completed_job_file",
  "transfer_receipt",
  "chat_attachment",
  "saved_artwork",
]);

// The Secretary: every customer upload and every transfer receipt.
const SECRETARY_CATEGORIES = new Set(["customer_upload", "transfer_receipt"]);

// The Designer, for assigned orders only.
const DESIGNER_CATEGORIES = new Set(["customer_upload", "design", "proof"]);

// The Operator, for assigned orders only.
const OPERATOR_CATEGORIES = new Set(["approved_proof", "production_file"]);

// Once deletion is approved, nobody may download the file any more.
const DOWNLOAD_BLOCKED_STATES = new Set(["approved", "deleted"]);

// ---------- Helpers ----------

const hasRole = (user, role) =>
  Array.isArray(user?.roles) && user.roles.includes(role);

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

// An approved proof is usable by production only when it is approved AND locked.
const operatorMayOpen = (file) =>
  file.category === "approved_proof"
    ? file.isApproved === true && file.isLocked === true
    : OPERATOR_CATEGORIES.has(file.category);

// If the lookup fails, the answer is "no", never "yes".
const checkAssignment = async (isAssigned, details) => {
  try {
    return (await isAssigned(details)) === true;
  } catch (error) {
    console.error("[files] Assignment check failed:", error?.message);
    return false;
  }
};

/**
 * May this user open this file?
 *
 * user:       req.user (id, roles, businessId)
 * file:       a File document or plain object
 * action:     "view" or "download"
 * isAssigned: async ({ user, orderId, role }) => boolean
 */
export const canAccessFile = async ({
  user,
  file,
  action = FILE_ACTIONS.VIEW,
  isAssigned = noAssignments,
}) => {
  if (!user || !file) return false;
  if (!Object.values(FILE_ACTIONS).includes(action)) return false;

  // Never across businesses.
  if (!sameId(user.businessId, file.businessId)) return false;

  // No downloads once deletion is approved or done.
  if (
    action === FILE_ACTIONS.DOWNLOAD &&
    DOWNLOAD_BLOCKED_STATES.has(file.deletionStatus)
  ) {
    return false;
  }

  // The stored file no longer exists. Only the Admin may see the record.
  if (file.deletionStatus === "deleted") {
    return action === FILE_ACTIONS.VIEW && hasRole(user, "admin");
  }

  if (hasRole(user, "admin")) return true;

  if (
    hasRole(user, "customer") &&
    sameId(user.id, file.ownerId) &&
    CUSTOMER_OWN_CATEGORIES.has(file.category)
  ) {
    return true;
  }

  if (hasRole(user, "secretary") && SECRETARY_CATEGORIES.has(file.category)) {
    return true;
  }

  if (
    hasRole(user, "designer") &&
    DESIGNER_CATEGORIES.has(file.category) &&
    file.orderId &&
    (await checkAssignment(isAssigned, {
      user,
      orderId: file.orderId,
      role: "designer",
    }))
  ) {
    return true;
  }

  if (
    hasRole(user, "operator") &&
    operatorMayOpen(file) &&
    file.orderId &&
    (await checkAssignment(isAssigned, {
      user,
      orderId: file.orderId,
      role: "operator",
    }))
  ) {
    return true;
  }

  // Riders, and everything else.
  return false;
};

/**
 * The database filter for "which files may this user list?".
 * Built from the SAME rules as canAccessFile, so the list and the
 * download can never disagree.
 *
 * Returns a list of alternatives (use them with $or). An empty list means
 * the user may list nothing. Designers and Operators get nothing here until
 * order assignments exist.
 */
export const fileListConditions = (user) => {
  if (!user) return [];

  // The Admin: no restriction.
  if (hasRole(user, "admin")) return [{}];

  const conditions = [];

  if (hasRole(user, "customer")) {
    conditions.push({
      ownerId: user.id,
      category: { $in: [...CUSTOMER_OWN_CATEGORIES] },
    });
  }

  if (hasRole(user, "secretary")) {
    conditions.push({ category: { $in: [...SECRETARY_CATEGORIES] } });
  }

  return conditions;
};