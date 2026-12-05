import mongoose from "mongoose";
import Business from "../../businesses/models/business.model.js";
import Service, { SERVICE_CATEGORIES } from "../models/service.model.js";
import { slugify } from "../../../utils/slugify.js";
import {
  RequestError,
  runInTransaction,
  handleRequestError,
} from "../../../utils/transaction.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";

const MAX_ADMIN_LIST = 200;

const publicService = (s) => ({
  id: s._id,
  name: s.name,
  slug: s.slug,
  description: s.description,
  category: s.category,
});

const adminService = (s) => ({
  ...publicService(s),
  sortOrder: s.sortOrder,
  isActive: s.isActive,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

const bad = (res, message) => res.status(400).json({ success: false, message });
const notFound = (res) =>
  res.status(404).json({ success: false, message: "Service not found." });

// Reads ONLY the fields we allow. Anything else is ignored.
const readServiceInput = (body, { partial }) => {
  const input = {};

  if (!partial || body.name !== undefined) {
    if (typeof body.name !== "string") return { error: "Please provide the service name." };
    const name = body.name.trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 100) {
      return { error: "The name must be between 2 and 100 characters." };
    }
    if (!slugify(name)) {
      return { error: "The name must contain letters or numbers." };
    }
    input.name = name;
  }

  if (!partial || body.category !== undefined) {
    if (!SERVICE_CATEGORIES.includes(body.category)) {
      return { error: `The category must be one of: ${SERVICE_CATEGORIES.join(", ")}.` };
    }
    input.category = body.category;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.trim().length > 500) {
      return { error: "The description must be text of at most 500 characters." };
    }
    input.description = body.description.trim();
  } else if (!partial) {
    input.description = "";
  }

  if (body.sortOrder !== undefined) {
    if (!Number.isInteger(body.sortOrder) || body.sortOrder < 0 || body.sortOrder > 9999) {
      return { error: "The sort order must be a whole number from 0 to 9999." };
    }
    input.sortOrder = body.sortOrder;
  } else if (!partial) {
    input.sortOrder = 0;
  }

  if (partial && body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") {
      return { error: "isActive must be true or false." };
    }
    input.isActive = body.isActive;
  }

  return { input };
};

// Public: the active services of the DPrince business.
export const listPublicServices = async (req, res, next) => {
  try {
    const business = await Business.findOne({ isActive: true }).select("_id").lean();

    const services = business
      ? await Service.find({ businessId: business._id, isActive: true })
          .sort({ sortOrder: 1, name: 1 })
          .lean()
      : [];

    return res.status(200).json({
      success: true,
      message: "Services retrieved successfully",
      data: services.map(publicService),
    });
  } catch (error) {
    next(error);
  }
};

// Admin: every service, active or not.
export const listAdminServices = async (req, res, next) => {
  try {
    const filter = { businessId: req.user.businessId };
    if (req.query.active === "true") filter.isActive = true;
    if (req.query.active === "false") filter.isActive = false;

    const services = await Service.find(filter)
      .sort({ sortOrder: 1, name: 1 })
      .limit(MAX_ADMIN_LIST)
      .lean();

    return res.status(200).json({
      success: true,
      message: "Services retrieved successfully",
      data: services.map(adminService),
    });
  } catch (error) {
    next(error);
  }
};

export const createService = async (req, res, next) => {
  const { error, input } = readServiceInput(req.body ?? {}, { partial: false });
  if (error) return bad(res, error);

  try {
    const service = await runInTransaction(async (session) => {
      const [created] = await Service.create(
        [
          {
            businessId: req.user.businessId,
            name: input.name,
            slug: slugify(input.name),
            description: input.description,
            category: input.category,
            sortOrder: input.sortOrder,
          },
        ],
        { session }
      );

      await recordAudit({
        actor: req.user,
        action: AUDIT_ACTIONS.SERVICE_CREATED,
        targetType: "Service",
        targetId: created._id,
        changes: {
          name: created.name,
          category: created.category,
          sortOrder: created.sortOrder,
        },
        reason: "Admin created a service",
        session,
      });

      return created;
    });

    return res.status(201).json({
      success: true,
      message: "Service created successfully",
      data: adminService(service),
    });
  } catch (err) {
    return handleRequestError(err, res, next, {
      duplicateMessage: "A service with this name already exists.",
    });
  }
};

export const updateService = async (req, res, next) => {
  const { serviceId } = req.params;
  if (!mongoose.isValidObjectId(serviceId)) return notFound(res);

  const { error, input } = readServiceInput(req.body ?? {}, { partial: true });
  if (error) return bad(res, error);
  if (Object.keys(input).length === 0) {
    return bad(res, "Please provide at least one field to update.");
  }

  try {
    const outcome = await runInTransaction(async (session) => {
      const service = await Service.findOne({
        _id: serviceId,
        businessId: req.user.businessId,
      }).session(session);
      if (!service) throw new RequestError("Service not found.", 404);

      // Which fields really change?
      const changes = {};
      for (const field of ["name", "description", "category", "sortOrder"]) {
        if (input[field] !== undefined && input[field] !== service[field]) {
          changes[field] = { from: service[field], to: input[field] };
        }
      }
      const activeChanged =
        input.isActive !== undefined && input.isActive !== service.isActive;

      // Nothing to change: save nothing, record nothing.
      if (Object.keys(changes).length === 0 && !activeChanged) {
        return { service, changed: false };
      }

      for (const [field, change] of Object.entries(changes)) {
        service[field] = change.to;
      }
      if (activeChanged) service.isActive = input.isActive;

      await service.save({ session });

      if (Object.keys(changes).length > 0) {
        await recordAudit({
          actor: req.user,
          action: AUDIT_ACTIONS.SERVICE_UPDATED,
          targetType: "Service",
          targetId: service._id,
          changes,
          reason: "Admin updated a service",
          session,
        });
      }

      if (activeChanged) {
        await recordAudit({
          actor: req.user,
          action: service.isActive
            ? AUDIT_ACTIONS.SERVICE_REACTIVATED
            : AUDIT_ACTIONS.SERVICE_DEACTIVATED,
          targetType: "Service",
          targetId: service._id,
          changes: { name: service.name },
          reason: service.isActive
            ? "Admin reactivated a service"
            : "Admin deactivated a service",
          session,
        });
      }

      return { service, changed: true };
    });

    return res.status(200).json({
      success: true,
      message: outcome.changed ? "Service updated successfully" : "No changes made",
      data: adminService(outcome.service),
    });
  } catch (err) {
    return handleRequestError(err, res, next, {
      duplicateMessage: "A service with this name already exists.",
    });
  }
};