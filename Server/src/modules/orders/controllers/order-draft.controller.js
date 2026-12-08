
import {
  createOrderDraft,
  updateOrderDraft,
  OrderDraftError,
} from "../services/order-draft.service.js";

export const createDraft = async (req, res, next) => {
  try {
    const order = await createOrderDraft({
      actor: req.user,
      input: req.body,
    });

    return res.status(201).json({
      success: true,
      message: "Order draft saved successfully.",
      data: order,
    });
  } catch (error) {
    if (error instanceof OrderDraftError) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    return next(error);
  }
};

export const updateDraft = async (req, res, next) => {
  try {
    const order = await updateOrderDraft({
      actor: req.user,
      orderId: req.params.orderId,
      input: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Order draft updated successfully.",
      data: order,
    });
  } catch (error) {
    if (error instanceof OrderDraftError) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    return next(error);
  }
};
