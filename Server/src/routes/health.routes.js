
import express from "express";

const router = express.Router();

router.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "DPrince API is running successfully",
  });
});

export default router;
