const FILE_CATEGORIES = new Set([
  "customer_upload",
  "design",
  "proof",
  "approved_proof",
  "production_file",
  "completed_job_file",
  "transfer_receipt",
  "chat_attachment",
  "saved_artwork",
]);

const SECRETARY_CATEGORIES = new Set([
  "customer_upload",
  "transfer_receipt",
]);

const DESIGNER_CATEGORIES = new Set([
  "customer_upload",
  "design",
  "proof",
]);

const OPERATOR_CATEGORIES = new Set([
  "approved_proof",
  "production_file",
]);

export const FILE_ACTIONS = Object.freeze({
  VIEW: "view",
  DOWNLOAD: "download",
});

const hasRole = (user, role) =>
  Array.isArray(user?.roles) && user.roles.includes(role);

const sameId = (a, b) =>
  a !== null &&
  a !== undefined &&
  b !== null &&
  b !== undefined &&
  String(a) === String(b);

const checkAssignment = async (isAssigned, details) => {
  if (typeof isAssigned !== "function") return false;

  try {
    return (await isAssigned(details)) === true;
  } catch {
    return false;
  }
};

const checkEligibleOrder = async (isEligibleOrder, details) => {
  if (typeof isEligibleOrder !== "function") return false;

  try {
    return (await isEligibleOrder(details)) === true;
  } catch {
    return false;
  }
};

export const canAccessFile = async ({
  isInPersonReview,
  user,
  file,
  action = FILE_ACTIONS.VIEW,
  isAssigned,
  isEligibleOrder,
  isCustomerOrderFile,
} = {}) => {
  if (!user || !file || !user.businessId || !Array.isArray(user.roles)) {
    return false;
  }

  if (!sameId(user.businessId, file.businessId)) {
    return false;
  }

  if (!Object.values(FILE_ACTIONS).includes(action)) {
    return false;
  }

  if (!FILE_CATEGORIES.has(file.category)) {
    return false;
  }

  const isAdmin = hasRole(user, "admin");
  const isDeleted = file.deletionStatus === "deleted";
  const deletionApproved = file.deletionStatus === "approved";

  // Deleted records are visible only to Admin.
  if (isDeleted) {
    return isAdmin && action === FILE_ACTIONS.VIEW;
  }

  // A file approved for deletion cannot be downloaded.
  if (action === FILE_ACTIONS.DOWNLOAD && deletionApproved) {
    return false;
  }

  // Admin can access every file belonging to their business.
  if (isAdmin) {
    return true;
  }

  // Customers can access their own uploads and receipts.
  // Proof access requires verification against their submitted registered order.
  if (hasRole(user, "customer")) {
    if (!sameId(file.ownerId, user.id)) {
      return false;
    }

    if (
      file.category === "customer_upload" ||
      file.category === "transfer_receipt"
    ) {
      return true;
    }

    if (
      file.category === "proof" ||
      file.category === "approved_proof"
    ) {
      return checkEligibleOrder(isCustomerOrderFile, {
        user,
        file,
        orderId: file.orderId,
      });
    }

    return false;
  }

  // Secretary's ordinary access remains limited to uploads and receipts.
  if (
    hasRole(user, "secretary") &&
    SECRETARY_CATEGORIES.has(file.category)
  ) {
    return true;
  }

  // Secretary may also view and download approved final designs
  // attached to any submitted order in the same business.
  //
  // This includes both registered and walk-in orders.
  // It does not grant access to working designs, ordinary proofs,
  // unapproved proofs, or production files.
  if (
    hasRole(user, "secretary") &&
    file.category === "approved_proof" &&
    file.isApproved === true &&
    file.isLocked === true &&
    file.orderId
  ) {
    return checkEligibleOrder(isEligibleOrder, {
      user,
      orderId: file.orderId,
    });
  }

  if (
    hasRole(user, "secretary") &&
    file.category === "proof" &&
    file.orderId &&
    (await checkEligibleOrder(isInPersonReview, { user, file }))
  ) {
    return true;
  }

  // Designer access is limited to assigned orders.
  if (
    hasRole(user, "designer") &&
    DESIGNER_CATEGORIES.has(file.category) &&
    file.orderId
  ) {
    return checkAssignment(isAssigned, {
      user,
      orderId: file.orderId,
      role: "designer",
    });
  }

  // The assigned designer may also open the approved, locked proof.
  if (
    hasRole(user, "designer") &&
    file.category === "approved_proof" &&
    file.isApproved === true &&
    file.isLocked === true &&
    file.orderId &&
    (await checkAssignment(isAssigned, { user, orderId: file.orderId, role: "designer" }))
  ) {
    return true;
  }

  // Operator access is limited to assigned orders.
  if (
    hasRole(user, "operator") &&
    file.orderId
  ) {
    const isApprovedProof =
      file.category === "approved_proof" &&
      file.isApproved === true &&
      file.isLocked === true;

    const isProductionFile =
      file.category === "production_file";

    if (isApprovedProof || isProductionFile) {
      return checkAssignment(isAssigned, {
        user,
        orderId: file.orderId,
        role: "operator",
      });
    }
  }

  // Riders do not receive file access.
  return false;
};

export const fileListConditions = (
  user,
  { approvedOrderIds = [], customerOrderIds = [] } = {}
) => {
  if (!user || !Array.isArray(user.roles)) {
    return [];
  }

  if (hasRole(user, "admin")) {
    return [{}];
  }

  if (hasRole(user, "customer")) {
    const conditions = [
      {
        ownerId: user.id,
        category: { $in: ["customer_upload", "transfer_receipt"] },
      },
    ];

    if (
      Array.isArray(customerOrderIds) &&
      customerOrderIds.length > 0
    ) {
      conditions.push({
        ownerId: user.id,
        category: { $in: ["proof", "approved_proof"] },
        orderId: { $in: customerOrderIds },
      });
    }

    return conditions;
  }

  const conditions = [];

  if (hasRole(user, "secretary")) {
    conditions.push({
      category: { $in: [...SECRETARY_CATEGORIES] },
    });

    if (
      Array.isArray(approvedOrderIds) &&
      approvedOrderIds.length > 0
    ) {
      conditions.push({
        category: "approved_proof",
        isApproved: true,
        isLocked: true,
        orderId: { $in: approvedOrderIds },
      });
    }
  }

  // Assignment-based file listing will be expanded with Checkpoint 11c.
  // Do not expose files merely because a user has a staff role.

  return conditions;
};