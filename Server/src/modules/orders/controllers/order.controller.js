import { OrderRuleError } from "../order.errors.js";
import { isStaffViewer, toPublicOrder } from "../order-presenter.js";
import { listOrders, getOrderDetail } from "../services/order-query.service.js";
import {
  createOrderDraft,
  updateOrderDraft,
  deleteOrderDraft,
} from "../services/order-draft.service.js";
import { submitDraftOrder } from "../services/order-submission.service.js";
import { cancelOrder } from "../services/order-cancel.service.js";
import { reorderOrder } from "../services/order-reorder.service.js";
import { recordWalkInOrder } from "../services/order-walk-in.service.js";

// Our own rule errors become clean replies; anything else goes on to
// the error handler (and shows the person nothing technical).
const sendError = (error, res, next) => {
  if (error instanceof OrderRuleError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
      ...(error.details?.length ? { details: error.details } : {}),
    });
  }
  return next(error);
};

// Wraps a handler so each one needs no try/catch of its own.
const handle = (work) => async (req, res, next) => {
  try {
    await work(req, res);
  } catch (error) {
    sendError(error, res, next);
  }
};

const shown = (order, req) => toPublicOrder(order, { isStaff: isStaffViewer(req.user) });

export const list = handle(async (req, res) => {
  const { orders, pagination } = await listOrders({ actor: req.user, query: req.query });
  res.status(200).json({ success: true, message: "Orders retrieved successfully", data: orders, pagination });
});

export const getOne = handle(async (req, res) => {
  const data = await getOrderDetail({ actor: req.user, orderId: req.params.orderId });
  res.status(200).json({ success: true, message: "Order retrieved successfully", data });
});

export const createDraft = handle(async (req, res) => {
  const order = await createOrderDraft({ actor: req.user, input: req.body });
  res.status(201).json({ success: true, message: "Draft saved.", data: shown(order, req) });
});

export const updateDraft = handle(async (req, res) => {
  const order = await updateOrderDraft({ actor: req.user, orderId: req.params.orderId, input: req.body });
  res.status(200).json({ success: true, message: "Draft updated.", data: shown(order, req) });
});

export const deleteDraft = handle(async (req, res) => {
  await deleteOrderDraft({ actor: req.user, orderId: req.params.orderId });
  res.status(200).json({ success: true, message: "Draft deleted.", data: { deleted: true } });
});

export const submit = handle(async (req, res) => {
  const order = await submitDraftOrder({ orderId: req.params.orderId, actor: req.user });
  res.status(200).json({ success: true, message: "Your order has been received.", data: shown(order, req) });
});

export const cancel = handle(async (req, res) => {
  const order = await cancelOrder({
    actor: req.user,
    orderId: req.params.orderId,
    reason: req.body?.reason,
  });
  res.status(200).json({ success: true, message: "Order cancelled.", data: shown(order, req) });
});

export const reorder = handle(async (req, res) => {
  const draft = await reorderOrder({ actor: req.user, orderId: req.params.orderId });
  res.status(201).json({ success: true, message: "A new draft was created from your earlier order.", data: shown(draft, req) });
});

export const recordWalkIn = handle(async (req, res) => {
  const order = await recordWalkInOrder({ actor: req.user, input: req.body });
  res.status(201).json({ success: true, message: "Walk-in order recorded.", data: shown(order, req) });
});