import { OrderRuleError } from "../../orders/order.errors.js";
import { UploadError } from "../../files/services/file-storage.service.js";
import { decideProof } from "../services/proof-decision.service.js";
import { listProofs, sendProof } from "../services/proof.service.js";

const handle = (code, message, work) => async (req, res, next) => {
  try {
    const data = await work({ actor: req.user, orderId: req.params.orderId, file: req.file });
    res.status(code).json({ success: true, message, data });
  } catch (error) {
    const status = error instanceof UploadError ? error.status
      : error instanceof OrderRuleError ? error.statusCode : null;
    if (!status) return next(error);
    res.status(status).json({ success: false, code: error.code, message: error.message });
  }
};

export const list = handle(200, "Proofs retrieved.", listProofs);
export const send = handle(201, "Proof sent.", sendProof);

export const decide = async (req, res, next) => {
  try {
    const { orderId, proofId } = req.params;
    const data = await decideProof({ actor: req.user, orderId, proofId, input: req.body });
    res.status(200).json({ success: true, message: "Decision recorded.", data });
  } catch (error) {
    if (!(error instanceof OrderRuleError)) return next(error);
    res.status(error.statusCode).json({ success: false, code: error.code, message: error.message });
  }
};
