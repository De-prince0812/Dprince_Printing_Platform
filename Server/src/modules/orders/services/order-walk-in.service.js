import Order from "../models/order.model.js";
import OrderStatusHistory from "../models/order-status-history.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../order.constants.js";
import { OrderSubmissionError } from "../order.errors.js";
import { looksLikeObjectId, normalizeRoles } from "../order-permissions.js";
import { getSubmissionProblems } from "../order-validation.js";
import { generateOrderNumber } from "./order-number.service.js";
import { notifyOrderReceived } from "./order-notifications.service.js";
import { resolveServices } from "./order-draft.service.js";

// Only these are read from the request. Anything else (status,
// orderNumber, businessId, serviceNameSnapshot...) is ignored, never trusted.
const text = (value) => (typeof value === "string" ? value : "");

const readItem = (raw, index, problems) => {
  const item = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};

  // Optional link to the catalogue (D120).
  let serviceId = null;
  if (item.serviceId !== undefined && item.serviceId !== null && item.serviceId !== "") {
    if (looksLikeObjectId(item.serviceId)) serviceId = String(item.serviceId);
    else problems.push({ field: `items.${index}.serviceId`, message: "That service is not valid." });
  }

  return {
    name: text(item.name).trim(),
    description: text(item.description),
    quantity: item.quantity,
    specifications: Array.isArray(item.specifications)
      ? item.specifications.map((s) => ({ key: text(s?.key), value: text(s?.value) }))
      : [],
    // Walk-in orders cannot have files; validation reports any supplied.
    files: Array.isArray(item.files) ? item.files : [],
    serviceId,
    // Filled in from the database only, never from the request.
    serviceNameSnapshot: "",
  };
};

const readAddress = (raw) =>
  raw && typeof raw === "object" && !Array.isArray(raw)
    ? {
        label: text(raw.label),
        street: text(raw.street),
        landmark: text(raw.landmark),
        city: text(raw.city),
        state: text(raw.state),
      }
    : null;

const readWalkInFields = (input = {}, problems) => ({
  customerName: text(input.customerName),
  customerPhone: text(input.customerPhone),
  customerEmail: text(input.customerEmail),
  customerInstructions: text(input.customerInstructions),
  items: Array.isArray(input.items)
    ? input.items.map((raw, index) => readItem(raw, index, problems))
    : [],
  fulfillmentMethod: typeof input.fulfillmentMethod === "string" ? input.fulfillmentMethod : null,
  deliveryAddress: readAddress(input.deliveryAddress),
});

// Decision D114/D115: a walk-in order is never a draft. The Secretary or
// Admin records it COMPLETE; it is numbered and enters the workflow at
// "Requested" in one step, or it does not exist.
export const recordWalkInOrder = async ({ actor, input, now = new Date() } = {}) => {
  if (!looksLikeObjectId(actor?.id) || !looksLikeObjectId(actor?.businessId)) {
    throw new OrderSubmissionError("A valid signed-in user is required.", "ORDER_ACTOR_INVALID", 403);
  }
  const roles = normalizeRoles(actor.roles);
  if (!roles.includes("secretary") && !roles.includes("admin")) {
    throw new OrderSubmissionError(
      "Only a Secretary or the Admin can record a walk-in order.",
      "WALK_IN_FORBIDDEN",
      403
    );
  }

  const serviceProblems = [];
  const fields = readWalkInFields(input, serviceProblems);

  // Same rule as drafts: only an ACTIVE service of this business, and its
  // name is copied. Runs first so a blank item name can default to it.
  await resolveServices(actor.businessId, fields.items, serviceProblems);

  // Validate BEFORE using an order number.
  const problems = [
    ...serviceProblems,
    ...getSubmissionProblems({
      ...fields,
      customerType: "walk_in",
      customerId: null,
    }),
  ];
  if (problems.length > 0) {
    throw new OrderSubmissionError(
      "Complete the order details before saving.",
      "ORDER_VALIDATION_FAILED",
      400,
      problems
    );
  }

  const submittedAt = new Date(now);
  const allocated = await generateOrderNumber({
    businessId: actor.businessId,
    date: submittedAt,
  });

  try {
    return await runInTransaction(async (session) => {
      const [order] = await Order.create(
        [
          {
            ...fields,
            businessId: actor.businessId,
            createdBy: actor.id,
            customerType: "walk_in",
            customerId: null,
            status: S.REQUESTED,
            orderNumber: allocated.orderNumber,
            orderYear: allocated.orderYear,
            orderSequence: allocated.orderSequence,
            submittedAt,
          },
        ],
        { session }
      );

      await OrderStatusHistory.create(
        [
          {
            businessId: order.businessId,
            orderId: order._id,
            fromStatus: null,
            toStatus: S.REQUESTED,
            actorType: "user",
            actorId: actor.id,
            actorRoles: roles,
            reason: "Order recorded by staff for a walk-in customer",
          },
        ],
        { session }
      );

      await recordAudit({
        actor,
        businessId: order.businessId,
        action: AUDIT_ACTIONS.ORDER_WALK_IN_RECORDED,
        targetType: "Order",
        targetId: order._id,
        changes: {
          orderNumber: order.orderNumber,
          itemCount: order.items.length,
          fulfillmentMethod: order.fulfillmentMethod,
        },
        reason: "Staff recorded a walk-in order",
        session,
      });

      await notifyOrderReceived({ order, actor, session });
      return order;
    });
  } catch (error) {
    // e.g. a name longer than the model allows.
    if (error?.name === "ValidationError") {
      throw new OrderSubmissionError(
        "Some order details are not valid.",
        "ORDER_VALIDATION_FAILED",
        400,
        Object.entries(error.errors ?? {}).map(([field, e]) => ({ field, message: e.message }))
      );
    }
    throw error;
  }
};