import AuditLog from "../models/auditLog.model.js";
import { AUDIT_ACTIONS } from "../auditActions.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export const listAuditLogs = async (req, res, next) => {
  try {
    // Turn the query-string text into safe numbers.
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1),
      MAX_LIMIT
    );

    // Only this Admin's business.
    const filter = { businessId: req.user.businessId };

    if (req.query.action !== undefined) {
      if (!Object.values(AUDIT_ACTIONS).includes(req.query.action)) {
        return res.status(400).json({
          success: false,
          message: "Unknown audit action filter.",
        });
      }
      filter.action = req.query.action;
    }
    const [entries, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1, _id: -1 }) // newest first; _id breaks ties
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("actorId", "name email") // show who, not just an ID
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Audit history retrieved successfully",
      data: entries,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    next(error);
  }
};