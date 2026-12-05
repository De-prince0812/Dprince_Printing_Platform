import mongoose from "mongoose";
import { slugify } from "../../../utils/slugify.js";

export const SERVICE_CATEGORIES = ["printing_branding", "souvenirs_gifts"];

const serviceSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: true,
      immutable: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    // The name with case, accents and punctuation removed: used to refuse
    // two services whose names only differ in spelling style.
    nameKey: { type: String, required: true },
    // Stable identifier, set once when the service is created.
    slug: { type: String, required: true, trim: true, lowercase: true, immutable: true },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    category: { type: String, enum: SERVICE_CATEGORIES, required: true },
    sortOrder: { type: Number, default: 0, min: 0, max: 9999 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

serviceSchema.pre("validate", function () {
  this.nameKey = slugify(this.name);
});

serviceSchema.index({ businessId: 1, nameKey: 1 }, { unique: true });
serviceSchema.index({ businessId: 1, slug: 1 }, { unique: true });

const Service = mongoose.model("Service", serviceSchema);

export default Service;