import Order from "../../orders/models/order.model.js";

// Customer proof access is limited to their own submitted registered orders.
// This deliberately excludes walk-in orders and working design files.
export const isCustomerOrderFile = async ({ user, file, orderId }) => {
  if (
    !user?.id ||
    !user?.businessId ||
    !orderId ||
    !file?.ownerId ||
    String(file.ownerId) !== String(user.id) ||
    !file.orderId ||
    String(file.orderId) !== String(orderId) ||
    !["proof", "approved_proof"].includes(file.category)
  ) {
    return false;
  }

  try {
    return Boolean(await Order.exists({
      _id: orderId,
      businessId: user.businessId,
      customerType: "registered",
      customerId: user.id,
      submittedAt: { $ne: null },
    }));
  } catch {
    return false;
  }
};
