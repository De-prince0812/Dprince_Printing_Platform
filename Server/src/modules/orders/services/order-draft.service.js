
import mongoose from "mongoose";

import Order from "../models/order.model.js";
import { ORDER_STATUSES } from "../order.constants.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";

const EDITABLE_DRAFT_FIELDS = [
  "customerName",
  "customerPhone",
  "customerEmail",
  "items",
  "fulfillmentMethod",
  "deliveryAddress",
];

const PROTECTED_FIELDS = [
  "businessId",
  "customerId",
  "customerType",
  "status",
  "statusHistory",
  "orderNumber",
  "orderYear",
  "orderSequence",
  "submittedAt",
  "createdAt",
  "updatedAt",
  "_id",
  "__v",
];

export class OrderDraftError extends Error {
  constructor(message, status = 400, code = "ORDER_DRAFT_ERROR") {
    super(message);
    this.name = "OrderDraftError";
    this.status = status;
    this.code = code;
  }
}

function getActorContext(actor) {
  if (!actor?.id || !mongoose.isValidObjectId(actor.id)) {
    throw new OrderDraftError(
      "Please log in to manage your order drafts.",
      401,
      "AUTHENTICATION_REQUIRED"
    );
  }

  if (!actor.roles?.includes("customer")) {
    throw new OrderDraftError(
      "Only customers can manage customer order drafts.",
      403,
      "ORDER_DRAFT_FORBIDDEN"
    );
  }

  if (!actor.businessId || !mongoose.isValidObjectId(actor.businessId)) {
    throw new OrderDraftError(
      "Your account is not linked to a valid business.",
      403,
      "BUSINESS_CONTEXT_REQUIRED"
    );
  }

  return {
    actorId: new mongoose.Types.ObjectId(actor.id),
    businessId: new mongoose.Types.ObjectId(actor.businessId),
  };
}

function readDraftFields(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new OrderDraftError("A valid order draft body is required.");
  }

  const attemptedProtectedFields = PROTECTED_FIELDS.filter((field) =>
    Object.hasOwn(input, field)
  );

  if (attemptedProtectedFields.length) {
    throw new OrderDraftError(
      `You cannot supply these fields: ${attemptedProtectedFields.join(", ")}.`,
      400,
      "PROTECTED_ORDER_FIELDS"
    );
  }

  const fields = {};

  for (const field of EDITABLE_DRAFT_FIELDS) {
    if (Object.hasOwn(input, field)) {
      fields[field] = input[field];
    }
  }

  return fields;
}

function assertDraftOwnership(order, context) {
  if (
    !order ||
    String(order.businessId) !== String(context.businessId) ||
    String(order.customerId) !== String(context.actorId)
  ) {
    throw new OrderDraftError(
      "Order draft was not found.",
      404,
      "ORDER_NOT_FOUND"
    );
  }

  if (
    order.status !== ORDER_STATUSES.DRAFT ||
    order.orderNumber ||
    order.submittedAt
  ) {
    throw new OrderDraftError(
      "Only an unsubmitted draft can be edited.",
      409,
      "ORDER_NOT_EDITABLE"
    );
  }
}

export async function createOrderDraft({ actor, input }) {
  const context = getActorContext(actor);
  const fields = readDraftFields(input);
  const session = await mongoose.startSession();

  let createdOrder;

  try {
    await session.withTransaction(async () => {
      const [order] = await Order.create(
        [
          {
            ...fields,
            businessId: context.businessId,
            customerId: context.actorId,
            customerType: "registered",
            createdBy: context.actorId,
            status: ORDER_STATUSES.DRAFT,
            orderNumber: null,
            orderYear: null,
            orderSequence: null,
            submittedAt: null,
            statusHistory: [],
          },
        ],
        { session }
      );

      await recordAudit({
        actor,
        businessId: context.businessId,
        action: AUDIT_ACTIONS.ORDER_DRAFT_CREATED,
        targetType: "Order",
        targetId: order._id,
        changes: {
          status: ORDER_STATUSES.DRAFT,
          itemCount: order.items?.length ?? 0,
        },
        reason: "Customer created an order draft",
        session,
      });

      createdOrder = order;
    });

    return createdOrder;
  } finally {
    await session.endSession();
  }
}

export async function updateOrderDraft({
  actor,
  orderId,
  input,
}) {
  const context = getActorContext(actor);

  if (!mongoose.isValidObjectId(orderId)) {
    throw new OrderDraftError(
      "Invalid order draft ID.",
      400,
      "INVALID_ORDER_ID"
    );
  }

  const fields = readDraftFields(input);

  if (Object.keys(fields).length === 0) {
    throw new OrderDraftError(
      "Provide at least one editable field to update.",
      400,
      "EMPTY_DRAFT_UPDATE"
    );
  }

  const session = await mongoose.startSession();
  let updatedOrder;

  try {
    await session.withTransaction(async () => {
      const order = await Order.findOne({
        _id: orderId,
        businessId: context.businessId,
        customerId: context.actorId,
      }).session(session);

      assertDraftOwnership(order, context);

      const previousItemCount = order.items?.length ?? 0;

      for (const [field, value] of Object.entries(fields)) {
        order.set(field, value);
      }

      await order.save({ session });

      await recordAudit({
        actor,
        businessId: context.businessId,
        action: AUDIT_ACTIONS.ORDER_DRAFT_UPDATED,
        targetType: "Order",
        targetId: order._id,
        changes: {
          updatedFields: Object.keys(fields),
          itemCount: {
            from: previousItemCount,
            to: order.items?.length ?? 0,
          },
        },
        reason: "Customer updated an order draft",
        session,
      });

      updatedOrder = order;
    });

    return updatedOrder;
  } catch (error) {
    if (error?.name === "VersionError") {
      throw new OrderDraftError(
        "This draft was changed elsewhere. Reload it before trying again.",
        409,
        "ORDER_DRAFT_CONFLICT"
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }
}
