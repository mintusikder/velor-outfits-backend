
import express from "express";

import {
  createOrder,
  getAllOrders,
  getOrderById,
  updateOrderStatus,
  deleteOrder,
  getMyOrders,
  getMyOrderById,
} from "../controllers/order.controller.js";

import {
  verifyAuth,
  optionalAuth,
} from "../middleware/verifyAuth.js";

import { requireAdmin } from "../middleware/requireAdmin.js";

const router = express.Router();

// ========================================
// CUSTOMER CHECKOUT
// Guest checkout supported
// Logged-in users are attached when session exists
// ========================================

router.post("/", optionalAuth, createOrder);

// ========================================
// CUSTOMER ORDER HISTORY
// Better Auth session required
// ========================================

// Get logged-in customer's orders
router.get("/my-orders", verifyAuth, getMyOrders);

// Get logged-in customer's specific order
router.get("/my-orders/:id", verifyAuth, getMyOrderById);

// ========================================
// ADMIN ORDER MANAGEMENT
// Better Auth session + admin role required
// ========================================

// Get all orders
router.get("/admin", verifyAuth, requireAdmin, getAllOrders);

// Get single order
router.get("/admin/:id", verifyAuth, requireAdmin, getOrderById);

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
