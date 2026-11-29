
import dotenv from "dotenv";
import connectDB from "../config/database.js";
import Business from "../modules/businesses/models/business.model.js";

dotenv.config();

const seedBusiness = async () => {
  try {
    await connectDB();

    // Check if the business already exists, if not, create it
    const business = await Business.findOneAndUpdate(
      { slug: "dprince_printing_services" },
      {
        $setOnInsert: {
          name: "DPrince_Printing_Services",
          slug: "dprince_printing_services",
          isActive: true,
        },
      },
      {
        upsert: true,
        returnDocument: "after", // Return the document after update/insert
      }
    );

    console.log("DPrince business record is ready:Business seeding completed successfully.");
    console.log({
      id: business._id,
      name: business.name,
      slug: business.slug,
    });

    process.exit(0);
  } catch (error) {
    console.error("Business seeding failed:", error.message);
    process.exit(1);
  }
};

seedBusiness();
