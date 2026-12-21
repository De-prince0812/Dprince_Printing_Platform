import mongoose from "mongoose";
import { NOTIFICATION_TYPES } from "../notificationTypes.js";

const notificationSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      immutable: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    type: {
      type: String,
      required: true,
      enum: Object.values(NOTIFICATION_TYPES),
      immutable: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      immutable: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
      immutable: true,
    },
    // Optional page on OUR site that the notification opens, e.g. "/orders/abc".
    // One leading slash, no spaces, no backslashes: so it can never point
    // to another website.
    link: {
      type: String,
      default: null,
      maxlength: 200,
      match: [/^\/(?!\/)[^\s\\]*$/, "A notification link must be a path on this site."],
      immutable: true,
    },
    // Empty until the person reads it. The only field that ever changes.
    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Fast "my newest notifications" and "my unread count".
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;