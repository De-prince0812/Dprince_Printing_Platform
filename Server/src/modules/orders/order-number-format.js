// Pure helper: builds the human-readable order number.
// Example: formatOrderNumber(2026, 125) -> "DPR-2026-000125".
// Kept in its own file so the model and the number service
// always use exactly the same format.


export const formatOrderNumber = (year, sequence) =>
  `DPR-${year}-${String(sequence).padStart(6, "0")}`;