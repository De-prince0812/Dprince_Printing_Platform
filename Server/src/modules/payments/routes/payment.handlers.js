import { OrderRuleError } from "../../orders/order.errors.js";
import { UploadError } from "../../files/services/file-storage.service.js";
import { listPayments, submitPayment } from "../services/payment.service.js";

export const sendError = (error, res, next) => {
  if (error instanceof UploadError) return res.status(error.status).json({ success: false, message: error.message });
  if (error?.name === "VersionError") {
    return res.status(409).json({ success: false, message: "This just changed. Reload and try again." });
  }
  if (!(error instanceof OrderRuleError)) return next(error);
  res.status(error.statusCode).json({ success: false, code: error.code, message: error.message });
};

export const list = async (req, res, next) => {
  try {
    const data = await listPayments({ actor: req.user, orderId: req.params.orderId });
    res.status(200).json({ success: true, message: "Payments retrieved.", data });
  } catch (error) {
    sendError(error, res, next);
  }
};

export const submit = async (req, res, next) => {
  try {
    const data = await submitPayment({ actor: req.user, orderId: req.params.orderId, input: req.body ?? {}, file: req.file });
    res.status(201).json({ success: true, message: "Receipt submitted. We will verify your payment.", data });
  } catch (error) {
    sendError(error, res, next);
  }
};
