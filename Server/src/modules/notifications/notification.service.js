import Notification from "./models/notification.model.js";

/**
 * Creates one notification for one person.
 * link:    optional page on our own site that the notification opens.
 * session: optional MongoDB session, so the notification is saved
 *          together with the change that caused it.
 */
export const createNotification = async ({
  userId,
  businessId,
  type,
  title,
  message,
  link,
  session,
}) => {
  const data = { userId, businessId, type, title, message };
  if (link) data.link = link; // the model refuses anything that is not a local path

  const [saved] = await Notification.create([data], session ? { session } : {});
  return saved;
};