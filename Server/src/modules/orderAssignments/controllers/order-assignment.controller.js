import { OrderRuleError } from "../../orders/order.errors.js";
import { getAssignmentOptions, assignStaff, startDesign } from "../services/order-assignment.service.js";

const handle = (message, work) => async (req, res, next) => {
  try {
    const data = await work({ ...req.body, actor: req.user, orderId: req.params.orderId });
    res.status(200).json({ success: true, message, data });
  } catch (error) {
    if (!(error instanceof OrderRuleError)) return next(error);
    res.status(error.statusCode).json({ success: false, code: error.code, message: error.message });
  }
};

export const options = handle("Assignments retrieved.", getAssignmentOptions);
export const assign = handle("Designer assigned.", assignStaff);
export const start = handle("Design started.", async (input) => {
  await startDesign(input);
  return { started: true };
});
