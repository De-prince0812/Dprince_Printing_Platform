import Notification from "./models/notification.model.js";

/**
 * Creates one notification for one person.
 * session: optional MongoDB session, so the notification is saved
 * together with the change that caused it.
 */

// This function creates a notification for a specific user and business, with the provided type, title, and message. It can optionally use a MongoDB session to ensure that the notification is saved atomically with other changes.
export const createNotification = async ({
  userId,
  businessId,
  type,
  title,
  message,
  session,
}) => {
  const [saved] = await Notification.create(
    [{ userId, businessId, type, title, message }],
    session ? { session } : {}
  );
  return saved;
};