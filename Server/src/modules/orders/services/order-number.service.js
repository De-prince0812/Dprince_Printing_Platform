
import mongoose from "mongoose";
import OrderNumberCounter from "../models/order-number-counter.model.js";

// DPrince operates in Nigeria, so the order year follows Lagos time.
// This avoids a year mismatch if the server is hosted in another timezone.
const BUSINESS_TIME_ZONE = "Africa/Lagos";

// If two requests try to create the first counter for a year at once,
// the unique index may reject one upsert. Retry that specific race.
const MAX_COUNTER_ATTEMPTS = 4;

// Get the calendar year in the business timezone.
export const getBusinessYear = (date = new Date()) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError("A valid date is required.");
  }

  const parts = new Intl.DateTimeFormat("en", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value;

  if (!year) {
    throw new Error("Could not determine the business year.");
  }

  return Number(year);
};

// Format the human-readable order number.
// Example: DPR-2026-000001.
const formatOrderNumber = (year, sequence) => {
  return `DPR-${year}-${String(sequence).padStart(6, "0")}`;
};

// Allocate one unique number for a business.
// IMPORTANT: This function intentionally does not accept a transaction
// session. The counter must not roll back if order submission later fails.
//
// A failed submission may leave a gap in the numbering sequence.
// That is acceptable because an issued number must never be reused.
export const generateOrderNumber = async ({
  businessId,
  date = new Date(),
} = {}) => {
  if (!businessId || !mongoose.isValidObjectId(businessId)) {
    throw new TypeError("A valid business ID is required.");
  }

  const year = getBusinessYear(date);

  for (
    let attempt = 1;
    attempt <= MAX_COUNTER_ATTEMPTS;
    attempt += 1
  ) {
    try {
      // MongoDB performs the increment atomically.
      // Concurrent requests receive different sequence numbers.
      const counter = await OrderNumberCounter.findOneAndUpdate(
        { businessId, year },
        {
          $inc: { sequence: 1 },

          // These fields are written only when the counter is first created.
          // They do not conflict with the increment of sequence.
          $setOnInsert: {
            businessId,
            year,
          },
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
          setDefaultsOnInsert: false,
        }
      );

      if (
        !counter ||
        !Number.isInteger(counter.sequence) ||
        counter.sequence < 1
      ) {
        throw new Error("The order-number counter returned an invalid sequence.");
      }

      // Return all three values so the submission service can store them
      // together on the Order document.
      return {
        orderNumber: formatOrderNumber(year, counter.sequence),
        orderYear: year,
        orderSequence: counter.sequence,
      };
    } catch (error) {
      // A duplicate-key error can happen when two first-time upserts race.
      // Retry only that specific error; do not hide other database failures.
      if (
        error?.code === 11000 &&
        attempt < MAX_COUNTER_ATTEMPTS
      ) {
        continue;
      }

      throw error;
    }
  }

  throw new Error("Could not allocate an order number after repeated attempts.");
};
