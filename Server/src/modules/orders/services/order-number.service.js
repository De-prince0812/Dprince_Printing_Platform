import mongoose from "mongoose";

import OrderNumberCounter from "../models/order-number-counter.model.js";
import { formatOrderNumber } from "../order-number-format.js";

// DPrince is in Nigeria, so the order year follows Lagos time,
// whatever timezone the server runs in.
const BUSINESS_TIME_ZONE = "Africa/Lagos";

// Two requests creating the very first counter of a year at the same
// moment can collide on the unique index. Retry only that case.
const MAX_COUNTER_ATTEMPTS = 4;

// The calendar year in Lagos. (31 Dec 23:30 UTC is already next year there.)
export const getBusinessYear = (date = new Date()) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError("A valid date is required.");
  }

  const year = new Intl.DateTimeFormat("en", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
  })
    .formatToParts(date)
    .find((part) => part.type === "year")?.value;

  if (!year) throw new Error("Could not determine the business year.");
  return Number(year);
};

// Issue the next number for a business.
// IMPORTANT: no session parameter, on purpose. The counter must NOT
// roll back if the order later fails to save, so a number is never
// reused. A failed submission leaves a gap, which is acceptable.
export const generateOrderNumber = async ({ businessId, date = new Date() } = {}) => {
  if (!businessId || !mongoose.isValidObjectId(businessId)) {
    throw new TypeError("A valid business ID is required.");
  }

  const year = getBusinessYear(date);

  for (let attempt = 1; attempt <= MAX_COUNTER_ATTEMPTS; attempt += 1) {
    try {
      // The filter creates the counter on first use (upsert); $inc is
      // atomic, so simultaneous requests receive different numbers.
      const counter = await OrderNumberCounter.findOneAndUpdate(
        { businessId, year },
        { $inc: { sequence: 1 } },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: false }
      );

      if (!counter || !Number.isInteger(counter.sequence) || counter.sequence < 1) {
        throw new Error("The order-number counter returned an invalid sequence.");
      }

      return {
        orderNumber: formatOrderNumber(year, counter.sequence),
        orderYear: year,
        orderSequence: counter.sequence,
      };
    } catch (error) {
      // Duplicate key = first-use race. Retry; hide nothing else.
      if (error?.code === 11000 && attempt < MAX_COUNTER_ATTEMPTS) continue;
      throw error;
    }
  }

  throw new Error("Could not allocate an order number after repeated attempts.");
};