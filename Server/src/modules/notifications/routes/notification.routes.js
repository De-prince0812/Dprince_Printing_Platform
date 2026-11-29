import express from "express";

import {
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
} from "../controllers/notification.controller.js";
import authenticate from "../../../middleware/authenticate.js";

const router = express.Router();

// Any logged-in user (customer or staff) may read THEIR OWN notifications.
router.use(authenticate);

router.get("/", listNotifications);
router.get("/unread-count", getUnreadCount);
router.post("/read-all", markAllAsRead);
router.patch("/:id/read", markAsRead);

// Deliberately no create, edit or delete routes.

export default router;