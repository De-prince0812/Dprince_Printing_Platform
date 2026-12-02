
import mongoose from "mongoose";
import bcrypt from "bcryptjs";


// Address schema definition
const addressSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 30 },
  street: { type: String, required: true, trim: true, maxlength: 200 },
  landmark: { type: String, trim: true, maxlength: 200, default: "" },
  city: { type: String, required: true, trim: true, maxlength: 80 },
  state: { type: String, required: true, trim: true, maxlength: 80 },
  isDefault: { type: Boolean, default: false },
});

// User schema definition
const userSchema = new mongoose.Schema(
  {
    businessId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      required: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },

    roles: {
      type: [
        {
          type: String,
          enum: [
            "customer",
            "secretary",
            "designer",
            "operator",
            "rider",
            "admin",
          ], //This supports the approved DPrince arrangement where employees may perform multiple responsibilities.
        },
      ],
      default: ["customer"], 
      //Public registration will never be allowed to assign an admin, designer, secretary or other staff role. Default role is "customer"
    },

    savedAddresses: {
      type: [addressSchema],
      default: [],
      validate: {
        validator: (addresses) => addresses.length <= 6,
        message: "You can save up to 6 addresses.",
      },
    },

    isActive: {
      type: Boolean,
      default: true,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  //automatically hashes a password before saving a user.
  
  this.password = await bcrypt.hash(this.password, 12); 
});

// Compare entered password with hashed password
userSchema.methods.comparePassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", userSchema);

export default User;
