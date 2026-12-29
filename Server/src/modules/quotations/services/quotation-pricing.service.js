import { OrderRuleError } from "../../orders/order.errors.js";
import { DELIVERY_RATE_PER_KM_KOBO as RATE, PAYMENT_TERM, QUOTATION_LIMITS as L } from "../quotation.constants.js";

// All money is in whole kobo (₦1 = 100 kobo), so sums never pick up decimal errors.
// Totals sent by the client are never read.

const fail = (field, message) => {
  throw new OrderRuleError(message, "QUOTATION_INVALID", 400, [{ field, message }]);
};

const money = (value, field, min = 0) => {
  if (!Number.isInteger(value) || value < min || value > L.MAX_TOTAL_KOBO) {
    fail(field, `${field} must be a whole number of kobo, at least ${min}.`);
  }
  return value;
};

const text = (value, field, max = 200) => {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean || clean.length > max) fail(field, `${field} is required (up to ${max} characters).`);
  return clean;
};

const list = (value, field, min, max) => {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    fail(field, `${field} must have ${min} to ${max} entries.`);
  }
  return value;
};

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

const priceDiscount = (discount, eligible) => {
  if (!discount) return { type: "none", value: 0, amount: 0 };
  const { type, value } = discount;
  let amount;
  if (type === "fixed") {
    amount = money(value, "discount.value", 1);
  } else if (type === "percentage") {
    if (typeof value !== "number" || !(value > 0 && value <= 100) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) {
      fail("discount.value", "A percentage must be above 0, at most 100, with up to 2 decimals.");
    }
    amount = Math.round((eligible * Math.round(value * 100)) / 10000);
  } else {
    fail("discount.type", "Discount type must be fixed or percentage.");
  }
  if (amount > eligible) fail("discount.value", "The discount cannot exceed the items and charges.");
  return { type, value, amount };
};

const priceDelivery = (delivery, fulfillmentMethod) => {
  if (fulfillmentMethod !== "delivery") {
    if (delivery) fail("delivery", "A pickup order has no delivery fee.");
    return null;
  }
  const km = delivery?.distanceKm;
  if (typeof km !== "number" || !(km > 0 && km <= L.MAX_DISTANCE_KM) || Math.abs(km * 1000 - Math.round(km * 1000)) > 1e-7) {
    fail("delivery.distanceKm", "Enter the one-way distance in km, with up to 3 decimals.");
  }
  const distanceMetres = Math.round(km * 1000);
  const calculatedFee = (distanceMetres * RATE) / 1000;
  const overridden = delivery.overrideFee !== undefined && delivery.overrideFee !== null;
  return {
    distanceMetres,
    ratePerKm: RATE,
    calculatedFee,
    fee: overridden ? money(delivery.overrideFee, "delivery.overrideFee") : calculatedFee,
    overrideReason: overridden ? text(delivery.overrideReason, "delivery.overrideReason", 500) : "",
  };
};

export const priceQuotation = (input = {}, { fulfillmentMethod } = {}) => {
  const items = list(input.items, "items", 1, L.MAX_LINES).map((item, i) => {
    const quantity = item?.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > L.MAX_QUANTITY) {
      fail(`items.${i}.quantity`, `Quantity must be a whole number from 1 to ${L.MAX_QUANTITY}.`);
    }
    const unitPrice = money(item.unitPrice, `items.${i}.unitPrice`);
    const lineTotal = money(quantity * unitPrice, `items.${i}.lineTotal`);
    return { description: text(item.description, `items.${i}.description`), quantity, unitPrice, lineTotal };
  });
  const charges = list(input.charges ?? [], "charges", 0, L.MAX_CHARGES).map((charge, i) => ({
    description: text(charge?.description, `charges.${i}.description`),
    amount: money(charge.amount, `charges.${i}.amount`, 1),
  }));

  const itemsSubtotal = sum(items, "lineTotal");
  const chargesTotal = sum(charges, "amount");
  const discount = priceDiscount(input.discount, itemsSubtotal + chargesTotal);
  const delivery = priceDelivery(input.delivery, fulfillmentMethod);
  const grandTotal = money(itemsSubtotal + chargesTotal - discount.amount + (delivery?.fee ?? 0), "grandTotal", 1);

  return { items, charges, itemsSubtotal, chargesTotal, discount, delivery, grandTotal, paymentTerm: PAYMENT_TERM };
};
