import "dotenv/config";
import app from "./app.js";
import connectDB from "./config/database.js";
import { verifyCloudinaryConnection } from "./config/cloudinary.js";

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(`DPrince server running on port ${PORT}`);
    });
    await verifyCloudinaryConnection();
    console.log("Cloudinary connected successfully to the Server.");

  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
