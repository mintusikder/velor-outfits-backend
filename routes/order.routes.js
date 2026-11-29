
import { Router } from "express";

import {
  createOrder,
  getAllOrders,
  getOrderById,
  updateOrderStatus,
  deleteOrder,
} from "../controllers/order.controller.js";

import { verifyAuth } from "../middleware/verifyAuth.js";
import { requireAdmin } from "../middleware/requireAdmin.js";

const router = Router();

// ========================================
// CUSTOMER CHECKOUT
// POST /api/v1/orders
// Guest checkout supported
// ========================================
router.post("/", createOrder);

// ========================================
// ADMIN ORDER MANAGEMENT
// Session + Admin required
// ========================================

// GET ALL ORDERS
router.get("/admin", verifyAuth, requireAdmin, getAllOrders);

// GET SINGLE ORDER
router.get("/admin/:id", verifyAuth, requireAdmin, getOrderById);

// UPDATE ORDER STATUS
router.patch(
  "/admin/:id/status",
  verifyAuth,
  requireAdmin,
  updateOrderStatus
);

// DELETE ORDER
router.delete(
  "/admin/:id",
  verifyAuth,
  requireAdmin,
  deleteOrder
);

export default router;
