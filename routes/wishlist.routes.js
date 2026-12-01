
import express from "express";

import {
  getWishlist,
  addToWishlist,
  removeFromWishlist,
  clearWishlist,
} from "../controllers/wishlist.controller.js";

import { verifyAuth } from "../middleware/verifyAuth.js";

const router = express.Router();

// All wishlist endpoints require login
router.use(verifyAuth);

// Get wishlist
router.get("/", getWishlist);

// Add product
router.post("/:productId", addToWishlist);

// Remove one product
router.delete("/:productId", removeFromWishlist);

// Clear entire wishlist
router.delete("/", clearWishlist);

export default router;
