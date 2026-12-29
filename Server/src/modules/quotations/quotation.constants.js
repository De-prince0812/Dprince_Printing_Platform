export const PAYMENT_TERM = "Full payment is required and must be confirmed before production begins.";
export const DELIVERY_RATE_PER_KM_KOBO = 20000; // ₦200 (Blueprint)
export const QUOTATION_STATUSES = Object.freeze(["pending", "accepted", "rejected", "withdrawn", "superseded"]);
export const QUOTATION_LIMITS = Object.freeze({
  MAX_LINES: 30,
  MAX_CHARGES: 10,
  MAX_QUANTITY: 100000,
  MAX_TOTAL_KOBO: 1_000_000_000_000, // ₦10 billion; keeps every sum exact
  MAX_DISTANCE_KM: 2000,
});
