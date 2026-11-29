import express from "express";

import {
  createOrder,
  getAllOrders,
  getOrderById,
  updateOrderStatus,
  deleteOrder,
} from "../controllers/order.controller.js";

import { verifyAuth } from "../middleware/verifyAuth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";

const router = express.Router();

// ========================================
// CUSTOMER CHECKOUT
// Public endpoint - guest checkout supported
// ========================================

router.post("/", createOrder);

// ========================================
// ADMIN ORDER MANAGEMENT
// Better Auth session + admin role required
// ========================================

// Get all orders
router.get(
  "/admin",
  verifyAuth,
  requireAdmin,
  getAllOrders
);

// Get single order
router.get(
  "/admin/:id",
  verifyAuth,
  requireAdmin,
  getOrderById
);

// Update order status
router.patch(
  "/admin/:id/status",
  verifyAuth,
  requireAdmin,
  updateOrderStatus
);

// Delete order
router.delete(
  "/admin/:id",
  verifyAuth,
  requireAdmin,
  deleteOrder
);

export default router;