import User from "../../users/models/user.model.js";
import { createNotification } from "../../notifications/notification.service.js";
import { NOTIFICATION_TYPES } from "../../notifications/notificationTypes.js";

// Who handles new orders: the active Secretaries. If the business has
// no active Secretary at all, the active Admins take over.
const findStaffRecipients = async (businessId, session) => {
  const findByRole = (role) =>
    User.find({ businessId, isActive: true, roles: role })
      .select("_id")
      .session(session)
      .lean();

  const secretaries = await findByRole("secretary");
  if (secretaries.length > 0) return secretaries.map((u) => u._id);

  const admins = await findByRole("admin");
  return admins.map((u) => u._id);
};

// Called inside the submission transaction. If a notification cannot be
// created, the whole submission is rolled back.
export const notifyOrderReceived = async ({ order, actor, session }) => {
  // The customer (if they have an account) gets a confirmation.
  if (order.customerType === "registered" && order.customerId) {
    await createNotification({
      userId: order.customerId,
      businessId: order.businessId,
      type: NOTIFICATION_TYPES.ORDER_RECEIVED,
      title: "We have received your order",
      message: `Your order ${order.orderNumber} has been received.`,
      link: `/orders/${order._id}`,
      session,
    });
  }

  // Staff are told about the new order, except the person who just acted.
  const recipients = (await findStaffRecipients(order.businessId, session)).filter(
    (id) => String(id) !== String(actor.id)
  );

  for (const userId of recipients) {
    await createNotification({
      userId,
      businessId: order.businessId,
      type: NOTIFICATION_TYPES.ORDER_NEW,
      title: "New order",
      message: `New order ${order.orderNumber} from ${order.customerName}.`,
      session,
    });
  }
};