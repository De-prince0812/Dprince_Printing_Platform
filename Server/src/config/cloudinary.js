
import "dotenv/config";
import { v2 as cloudinary } from "cloudinary";

// Make sure the Cloudinary environment variable exists.
if (!process.env.CLOUDINARY_URL) {
  throw new Error("CLOUDINARY_URL is missing from the Server .env file");
}

// Use secure HTTPS URLs.
cloudinary.config({
  secure: true,
});

// Verify that the backend can communicate with Cloudinary.
export const verifyCloudinaryConnection = async () => {
  try {
    const result = await cloudinary.api.ping();

    if (result.status !== "ok") {
      throw new Error("Cloudinary returned an unexpected response");
    }

    return result;
  } catch (error) {
    throw new Error(`Cloudinary connection failed: ${error.message}`);
  }
};

export default cloudinary;
