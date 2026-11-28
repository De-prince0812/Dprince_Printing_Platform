
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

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
      type: [String],
      default: [],
    },

    isActive: {
      type: Boolean,
      default: true,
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
