
import mongoose from "mongoose";

const { Schema } = mongoose;

// This model stores the last sequence number issued by a business
// during a particular year.
//
// Example:
// businessId: DPrince
// year: 2026
// sequence: 125
//
// The next successful allocation for that business and year
// will receive sequence 126.
const orderNumberCounterSchema = new Schema(
  {
    businessId: {
      type: Schema.Types.ObjectId,
      ref: "Business",
      required: true,

      // A counter must always belong to the same business.
      immutable: true,
    },

    year: {
      type: Number,
      required: true,
      min: 2000,

      // A counter record belongs to one calendar year.
      immutable: true,
    },

    sequence: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    // Track when the counter record was created and updated.
    timestamps: true,
  }
);

// Guarantee one counter per business per year.
// The database enforces this even if two requests arrive together.
orderNumberCounterSchema.index(
  { businessId: 1, year: 1 },
  {
    unique: true,
    name: "unique_business_order_counter_year",
  }
);

// Reuse the registered model if this file is imported more than once.
// This avoids Mongoose's OverwriteModelError.
const OrderNumberCounter =
  mongoose.models.OrderNumberCounter ||
  mongoose.model("OrderNumberCounter", orderNumberCounterSchema);

export default OrderNumberCounter;
