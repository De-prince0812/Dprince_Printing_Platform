import mongoose from "mongoose";
import Notification from "../models/notification.model.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const toPublic = (n) => ({
  id: n._id,
  type: n.type,
  title: n.title,
  message: n.message,
  isRead: n.readAt !== null,
  createdAt: n.createdAt,
  link: n.link ?? null,
});

const notFound = (res) =>
  res.status(404).json({ success: false, message: "Notification not found." });

export const listNotifications = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || DEFAULT_LIMIT, 1),
      MAX_LIMIT
    );

    // Only MY notifications, always.
    const filter = { userId: req.user.id };

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ ...filter, readAt: null }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Notifications retrieved successfully",
      data: items.map(toPublic),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      unreadCount,
    });
  } catch (error) {
    next(error);
  }
};

export const getUnreadCount = async (req, res, next) => {
  try {
    const count = await Notification.countDocuments({
      userId: req.user.id,
      readAt: null,
    });

    return res.status(200).json({
      success: true,
      message: "Unread count retrieved successfully",
      data: { count },
    });
  } catch (error) {
    next(error);
  }
};

export const markAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return notFound(res);

    // Scoped to the logged-in user: someone else's id looks "not found".
    const notification = await Notification.findOne({
      _id: id,
      userId: req.user.id,
    });
    if (!notification) return notFound(res);

    // Marking one that is already read is harmless.
    if (!notification.readAt) {
      notification.readAt = new Date();
      await notification.save();
    }

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
      data: toPublic(notification),
    });
  } catch (error) {
    next(error);
  }
};

export const markAllAsRead = async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { userId: req.user.id, readAt: null },
      { $set: { readAt: new Date() } }
    );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read",
      data: { updated: result.modifiedCount },
    });
  } catch (error) {
    next(error);
  }
};