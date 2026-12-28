import File from "../../files/models/file.model.js";
import { storeUploadedFile, discardUnsentStoredFile } from "../../files/services/file-storage.service.js";
import Order from "../../orders/models/order.model.js";
import User from "../../users/models/user.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { createNotification } from "../../notifications/notification.service.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../../orders/order.constants.js";
import { OrderRuleError } from "../../orders/order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../../orders/order-permissions.js";
import { isOrderOwner } from "../../orders/order-access.js";
import { applyOrderTransition } from "../../orders/services/order-transition.service.js";
import { isAssigned } from "../../orderAssignments/services/order-assignment.service.js";

const PROOF_CATEGORIES = ["proof", "approved_proof"];
const notFound = () => new OrderRuleError("Order not found.", "ORDER_NOT_FOUND", 404);

// The order, only for its owner, the Admin or its assigned designer.
const loadForProofs = async (orderId, actor) => {
  if (!looksLikeObjectId(orderId)) throw notFound();
  const order = await Order.findOne({ _id: orderId, businessId: actor.businessId }).lean();
  if (!order || order.status === S.DRAFT) throw notFound();

  const roles = normalizeRoles(actor.roles);
  const allowed =
    roles.includes("admin") ||
    isOrderOwner(order, actor) ||
    (roles.includes("designer") && (await isAssigned({ user: actor, orderId, role: "designer" })));
  if (!allowed) throw notFound();
  return order;
};

export const isInPersonReview = async ({ user, file }) => {
  const waiting = await Order.exists({
    _id: file.orderId,
    businessId: user.businessId,
    customerType: "walk_in",
    status: S.PROOF_SENT,
  });
  if (!waiting) return false;
  const newest = await File.findOne({ orderId: file.orderId, category: "proof" })
    .sort({ versionNumber: -1 }).select("_id").lean();
  return String(newest?._id) === String(file._id);
};

const latestProof = (orderId) =>
  File.findOne({ orderId, category: { $in: PROOF_CATEGORIES } }).sort({ versionNumber: -1 });

export const listProofs = async ({ actor, orderId }) => {
  let order;
  let files;
  try {
    order = await loadForProofs(orderId, actor);
    files = await File.find({ orderId: order._id, category: { $in: PROOF_CATEGORIES } })
      .sort({ versionNumber: -1 })
      .lean();
  } catch (error) {
    // The Secretary's limited view: the approved proof, or a walk-in's proof awaiting a decision.
    if (!normalizeRoles(actor.roles).includes("secretary") || !looksLikeObjectId(orderId)) throw error;
    const newest = await latestProof(orderId).where({ businessId: actor.businessId }).lean();
    // The approved proof stays available to the Secretary afterwards.
    const approved = newest?.category === "approved_proof" && newest.isApproved && newest.isLocked;
    if (!newest || (!approved && !(await isInPersonReview({ user: actor, file: newest })))) throw error;
    files = [newest];
  }
  return files.map((file) => ({
    id: String(file._id),
    version: file.versionNumber,
    filename: file.originalFilename,
    approved: file.isApproved,
    sentAt: file.createdAt,
  }));
};

// Saves a new proof version and sends it to the customer in one action.
// `store` is replaceable so tests never touch cloud storage.
export const sendProof = async ({ actor, orderId, file, store = storeUploadedFile }) => {
  const order = await loadForProofs(orderId, actor);
  const roles = normalizeRoles(actor.roles);
  if (!roles.includes("designer") && !roles.includes("admin")) throw notFound();
  if (order.status !== S.IN_DESIGN) {
    throw new OrderRuleError("A proof can only be sent while the order is In Design.", "PROOF_STAGE", 409);
  }

  const previous = await latestProof(order._id);
  const version = previous ? previous.versionNumber + 1 : 1;

  // Stored first as a private "design" file, so nobody sees it unless sending succeeds.
  const stored = await store({
    user: actor,
    file,
    record: {
      category: "design",
      ownerId: order.customerId ?? actor.id, // the registered customer may open it
      versionNumber: version,
      previousVersionId: previous?._id ?? null,
    },
  });

  try {
    return await runInTransaction(async (session) => {
      const fresh = await Order.findById(order._id).session(session);
      const proof = await File.findById(stored._id).session(session);
      proof.category = "proof";
      proof.orderId = fresh._id;
      proof.versionGroupId = previous?.versionGroupId ?? proof._id;
      await proof.save({ session });

      await applyOrderTransition({ order: fresh, toStatus: S.PROOF_SENT, actor, session });
      await recordAudit({
        actor,
        businessId: fresh.businessId,
        action: AUDIT_ACTIONS.ORDER_PROOF_SENT,
        targetType: "Order",
        targetId: fresh._id,
        changes: { proofVersion: version },
        reason: "Proof sent for review",
        session,
      });

      // Online customers are told; for walk-ins the Secretaries arrange the review.
      const recipients = fresh.customerId
        ? [fresh.customerId]
        : (await User.find({ businessId: fresh.businessId, isActive: true, roles: "secretary" })
            .select("_id").session(session).lean()).map((u) => u._id);
      for (const userId of recipients) {
        await createNotification({
          userId,
          businessId: fresh.businessId,
          type: NOTIFICATION_TYPES.ORDER_PROOF_READY,
          title: "Proof ready for review",
          message: `Proof version ${version} for order ${fresh.orderNumber} is ready.`,
          link: `/orders/${fresh._id}`,
          session,
        });
      }
      return { id: String(proof._id), version };
    });
  } catch (error) {
    // Preserve the original transaction error if cleanup itself fails.
    try {
      await discardUnsentStoredFile({
        fileId: stored._id,
        businessId: order.businessId,
        uploaderId: actor.id,
      });
    } catch (cleanupError) {
      console.error(
        "[proofs] Failed to clean up an unsent proof file:",
        cleanupError?.message
      );
    }

    throw error;
  }
};
