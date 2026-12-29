import { OrderRuleError } from "../../orders/order.errors.js";
import * as service from "../services/quotation.service.js";

const handle = (code, message, work) => async (req, res, next) => {
  try {
    const { orderId, version } = req.params;
    const data = await work({ actor: req.user, orderId, version: Number(version), input: req.body ?? {} });
    res.status(code).json({ success: true, message, data });
  } catch (error) {
    if (error?.name === "VersionError" || error?.code === 11000) {
      return res.status(409).json({ success: false, code: "QUOTATION_CHANGED", message: "The quotation just changed. Reload and try again." });
    }
    if (!(error instanceof OrderRuleError)) return next(error);
    res.status(error.statusCode).json({ success: false, code: error.code, message: error.message, details: error.details });
  }
};

export const history = handle(200, "Quotations retrieved.", service.getQuotationHistory);
export const send = handle(201, "Quotation sent.", service.sendQuotation);
export const withdraw = handle(200, "Quotation withdrawn.", service.withdrawQuotation);
export const returnToDesign = handle(200, "Order returned to design.", service.returnToDesign);
export const decide = handle(200, "Decision recorded.", service.decideQuotation);
