import mongoose from "mongoose";

// An error we choose to show the person, with its HTTP status.
export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "RequestError";
    this.status = status;
  }
}

// Runs the work inside one transaction: everything is saved, or nothing is.
export const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

// Turns the errors we expect into clean replies; anything else goes on.
export const handleRequestError = (
  error,
  res,
  next,
  { duplicateMessage = "That record already exists." } = {}
) => {
  if (error instanceof RequestError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ success: false, message: duplicateMessage });
  }
  return next(error);
};