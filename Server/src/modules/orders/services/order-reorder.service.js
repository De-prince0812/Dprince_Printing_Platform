import Order from "../models/order.model.js";
import Service from "../../serviceCatalogue/models/service.model.js";
import { recordAudit } from "../../audit/audit.service.js";
import { AUDIT_ACTIONS } from "../../audit/auditActions.js";
import { runInTransaction } from "../../../utils/transaction.js";
import { ORDER_STATUSES as S } from "../order.constants.js";
import { OrderDraftError } from "../order.errors.js";
import { looksLikeObjectId } from "../order-permissions.js";
import { canManageDraft } from "../order-access.js";
import {
  assertCustomerActor,
  assertDraftCapacity,
  asDraftError,
} from "./order-draft.service.js";

const text = (v) => (typeof v === "string" ? v : "");
const notFound = () => new OrderDraftError("Order not found.", "ORDER_NOT_FOUND", 404);

// ORDER AGAIN (decision D116): makes a NEW DRAFT from one of the customer's
// own submitted orders. The new order gets its own number when submitted
// and goes through the whole workflow again (new proof, new quote).
// Nothing from the old order is reused: no files, no proof, no quote.
export const reorderOrder = async ({ actor, orderId } = {}) => {
  assertCustomerActor(actor);
  if (!looksLikeObjectId(orderId)) throw notFound();

  try {
    return await runInTransaction(async (session) => {
      const source = await Order.findOne({ _id: orderId, businessId: actor.businessId })
        .session(session)
        .lean();

      // Not yours, walk-in, other business, or missing: all "not found".
      if (!source || !canManageDraft(source, actor)) throw notFound();

      if (source.status === S.DRAFT) {
        throw new OrderDraftError(
          "This is still a draft. Edit and submit it instead.",
          "ORDER_NOT_REORDERABLE",
          409
        );
      }

      await assertDraftCapacity(actor, session);

      // Keep a service link only if the service is still active;
      // otherwise the item keeps its name as plain text.
      const serviceIds = [
        ...new Set(source.items.map((i) => i.serviceId).filter(Boolean).map(String)),
      ];
      const active = serviceIds.length
        ? await Service.find({ _id: { $in: serviceIds }, businessId: actor.businessId, isActive: true })
            .select("name")
            .session(session)
            .lean()
        : [];
      const activeById = new Map(active.map((s) => [String(s._id), s]));

      const items = source.items.map((item) => {
        const service = item.serviceId ? activeById.get(String(item.serviceId)) : null;
        return {
          name: item.name ?? "",
          serviceId: service ? service._id : null,
          serviceNameSnapshot: service ? service.name : "",
          description: item.description ?? "",
          quantity: item.quantity ?? null,
          specifications: (item.specifications ?? []).map((s) => ({ key: s.key, value: s.value })),
          files: [], // files stay with their original order
        };
      });

      const a = source.deliveryAddress;
      const deliveryAddress =
        source.fulfillmentMethod === "delivery" && a
          ? { label: a.label ?? "", street: a.street ?? "", landmark: a.landmark ?? "", city: a.city ?? "", state: a.state ?? "" }
          : null;

      const [draft] = await Order.create(
        [
          {
            businessId: actor.businessId,
            createdBy: actor.id,
            customerId: actor.id,
            customerType: "registered",
            status: S.DRAFT,
            // Contact details come from the customer's current profile.
            customerName: text(actor.name).trim(),
            customerPhone: text(actor.phone).trim(),
            customerEmail: text(actor.email).trim(),
            customerInstructions: source.customerInstructions ?? "",
            items,
            fulfillmentMethod: source.fulfillmentMethod ?? null,
            deliveryAddress,
          },
        ],
        { session }
      );

      await recordAudit({
        actor,
        businessId: draft.businessId,
        action: AUDIT_ACTIONS.ORDER_REORDERED,
        targetType: "Order",
        targetId: draft._id,
        // Ids and counts only: never address text.
        changes: { sourceOrderId: String(source._id), itemCount: items.length },
        reason: "Customer started a new order from an earlier one",
        session,
      });

      return draft;
    });
  } catch (error) {
    throw asDraftError(error);
  }
};