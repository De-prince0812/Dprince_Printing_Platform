import express from "express";

import { 
    createStaff, 
    listStaff, 
    changeStaffRoles,
    deactivateStaff,
    reactivateStaff 

} from "../controllers/staff.controller.js";
import authenticate from "../../../middleware/authenticate.js";
import authorizeRoles from "../../../middleware/authorizeRoles.js";

const router = express.Router();

// Admin only. Every route in this file.
router.use(authenticate, authorizeRoles("admin"));

router.get("/", listStaff);
router.post("/", createStaff);
router.patch("/:staffId/roles", changeStaffRoles);
router.patch("/:staffId/deactivate", deactivateStaff);
router.patch("/:staffId/reactivate", reactivateStaff);

export default router;