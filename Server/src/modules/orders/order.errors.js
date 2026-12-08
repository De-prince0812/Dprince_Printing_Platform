// Errors the order rules raise on purpose.
// Each carries a short machine-readable code (for tests and screens),
// an HTTP status, and an optional list of detailed problems.

class OrderRuleError extends Error {
  constructor(message, code, statusCode = 400, details = []) {
    super(message);
    this.name = "OrderRuleError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details; // e.g. [{ field, message }]
  }
}

// Raised when a status change is refused.
export class OrderTransitionError extends OrderRuleError {
  constructor(message, code, statusCode = 400, details = []) {
    super(message, code, statusCode, details);
    this.name = "OrderTransitionError";
  }
}

// Raised when a draft cannot be submitted.
export class OrderSubmissionError extends OrderRuleError {
  constructor(message, code, statusCode = 400, details = []) {
    super(message, code, statusCode, details);
    this.name = "OrderSubmissionError";
  }
}
// Raised when a draft cannot be created, changed or deleted.
export class OrderDraftError extends OrderRuleError {
  constructor(message, code, statusCode = 400, details = []) {
    super(message, code, statusCode, details);
    this.name = "OrderDraftError";
  }
}

// Controllers use this to recognise either kind with one check.
export { OrderRuleError };