import { ORDER_LIMITS, ORDER_FULFILLMENT_METHODS } from "./order.constants.js";

// Pure function: reads an order (a plain object or a Mongoose document)
// and returns a list of problems. An empty list means "ready to submit".
// It never changes the order and never touches the database.

const isBlank = (value) =>
  typeof value !== "string" || value.trim().length === 0;

export const getSubmissionProblems = (order) => {
  const problems = [];
  const add = (field, message) => problems.push({ field, message });

  if (!order) {
    add("order", "There is no order to check.");
    return problems;
  }

  // --- Customer contact details ---
  if (isBlank(order.customerName)) {
    add("customerName", "Customer name is required.");
  }
  if (isBlank(order.customerPhone)) {
    add("customerPhone", "Customer phone number is required.");
  }

  // --- Registered customer or walk-in must be consistent ---
  const isWalkIn = order.customerType === "walk_in";
  if (order.customerType === "registered") {
    if (!order.customerId) {
      add("customerId", "A registered-customer order must reference a customer account.");
    }
  } else if (isWalkIn) {
    if (order.customerId) {
      add("customerId", "A walk-in order must not be linked to an account.");
    }
  } else {
    add("customerType", "The customer type must be registered or walk-in.");
  }

  // --- Items ---
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) {
    add("items", "A submitted order must contain at least one item.");
  }
  if (items.length > ORDER_LIMITS.MAX_ITEMS) {
    add("items", `An order can have at most ${ORDER_LIMITS.MAX_ITEMS} items.`);
  }

  items.forEach((item, index) => {
    const where = `items.${index}`;

    if (isBlank(item?.name)) {
      add(`${where}.name`, "Every order item must have a name.");
    }

    const quantity = item?.quantity;
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > ORDER_LIMITS.MAX_QUANTITY
    ) {
      add(
        `${where}.quantity`,
        `Quantity must be a whole number from 1 to ${ORDER_LIMITS.MAX_QUANTITY}.`
      );
    }

    const files = Array.isArray(item?.files) ? item.files : [];
    if (files.length > ORDER_LIMITS.MAX_FILES_PER_ITEM) {
      add(
        `${where}.files`,
        `An item can have at most ${ORDER_LIMITS.MAX_FILES_PER_ITEM} files.`
      );
    }
    // No account owns a walk-in customer's files, so none can be attached.
    if (isWalkIn && files.length > 0) {
      add(`${where}.files`, "Files cannot be attached to a walk-in order.");
    }

    const specs = Array.isArray(item?.specifications) ? item.specifications : [];
    if (specs.length > ORDER_LIMITS.MAX_SPECIFICATIONS) {
      add(
        `${where}.specifications`,
        `An item can have at most ${ORDER_LIMITS.MAX_SPECIFICATIONS} specifications.`
      );
    }
    specs.forEach((spec, specIndex) => {
      const specWhere = `${where}.specifications.${specIndex}`;
      if (isBlank(spec?.key) || spec.key.trim().length > ORDER_LIMITS.SPEC_KEY_MAX) {
        add(
          `${specWhere}.key`,
          `A specification name is required (up to ${ORDER_LIMITS.SPEC_KEY_MAX} characters).`
        );
      }
      if (isBlank(spec?.value) || spec.value.trim().length > ORDER_LIMITS.SPEC_VALUE_MAX) {
        add(
          `${specWhere}.value`,
          `A specification value is required (up to ${ORDER_LIMITS.SPEC_VALUE_MAX} characters).`
        );
      }
    });
  });

  // --- Pickup or delivery ---
  if (!ORDER_FULFILLMENT_METHODS.includes(order.fulfillmentMethod)) {
    add("fulfillmentMethod", "Choose pickup or delivery.");
  } else if (order.fulfillmentMethod === "delivery") {
    const address = order.deliveryAddress;
    if (
      !address ||
      isBlank(address.street) ||
      isBlank(address.city) ||
      isBlank(address.state)
    ) {
      add("deliveryAddress", "A delivery order needs a street, city and state.");
    }
  } else if (order.deliveryAddress) {
    add("deliveryAddress", "A pickup order must not contain a delivery address.");
  }

  return problems;
};