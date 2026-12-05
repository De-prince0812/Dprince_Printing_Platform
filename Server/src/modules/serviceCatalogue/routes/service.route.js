import express from "express";

import {
  listPublicServices,
  listAdminServices,
  createService,
  updateService,
} from "../controllers/service.controller.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";

// Anyone may see the active services.
const publicServiceRoutes = express.Router();
publicServiceRoutes.get("/", listPublicServices);

// Only the Admin manages them.
export const adminServiceRoutes = express.Router();
adminServiceRoutes.use(authenticate, authorizeRoles("admin"));
adminServiceRoutes.get("/", listAdminServices);
adminServiceRoutes.post("/", createService);
adminServiceRoutes.patch("/:serviceId", updateService);

export default publicServiceRoutes;