
import "dotenv/config";

import express from "express";
import cors from "cors";

import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth/auth.js";

import { connectDB, getDB } from "./config/db.js";
import { initializeProductIndexes } from "./config/productIndexes.js";
import { initializeWishlistIndexes } from "./controllers/wishlist.controller.js";

// ========================================
// API ROUTES
// ========================================
import productRoutes from "./routes/product.routes.js";
import protectedRoutes from "./routes/protected.routes.js";
import userRoutes from "./routes/user.routes.js";
import orderRoutes from "./routes/order.routes.js";
import wishlistRoutes from "./routes/wishlist.routes.js";

// ========================================
// APP CONFIGURATION
// ========================================
const app = express();
const PORT = process.env.PORT || 5000;

// ========================================
// CORS CONFIGURATION
// ========================================

const allowedOrigins = [
  "http://localhost:3000",
  "https://velor-outfits-frontend.vercel.app",

  // Additional frontend origins from environment variable
  ...(process.env.CLIENT_URL || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]
  .map((origin) => origin.replace(/\/+$/, ""))
  .filter((origin, index, origins) => origins.indexOf(origin) === index);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests without an Origin header (Postman, server-to-server)
    if (!origin) {
      return callback(null, true);
    }

    const normalizedOrigin = origin.replace(/\/+$/, "");

    if (allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    console.warn("CORS blocked origin:", origin);

    return callback(null, false);
  },

  credentials: true,

  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],

  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Cookie",
  ],
};

// CORS must be registered before Better Auth and API routes.
app.use(cors(corsOptions));

// Handle preflight requests
app.options(/.*/, cors(corsOptions));

// ========================================
// BETTER AUTH HANDLER
// ========================================
// Keep this before Express body parsers.
app.all("/api/auth/*splat", toNodeHandler(auth));

// ========================================
// BODY PARSER
// ========================================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ========================================
// HOME ROUTE
// ========================================
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to VELOR OUTFITS API",
    version: "1.0.0",
  });
});

// ========================================
// HEALTH CHECK
// ========================================
app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Backend server is running",
    timestamp: new Date().toISOString(),
  });
});

// ========================================
// MONGODB TEST
// ========================================
app.get("/api/v1/test-db", async (req, res, next) => {
  try {
    const db = getDB();

    res.status(200).json({
      success: true,
      message: "MongoDB connected successfully",
      database: db.databaseName,
    });
  } catch (error) {
    next(error);
  }
});

// ========================================
// PROTECTED API ROUTES
// ========================================
app.use("/api/v1/protected", protectedRoutes);

// ========================================
// USER PROFILE ROUTES
// ========================================
app.use("/api/v1/users", userRoutes);

// ========================================
// ORDER API ROUTES
// ========================================
app.use("/api/v1/orders", orderRoutes);

// ========================================
// PRODUCT API ROUTES
// ========================================
app.use("/api/v1/products", productRoutes);

// ========================================
// WISHLIST API ROUTES
// ========================================
app.use("/api/v1/wishlist", wishlistRoutes);

// ========================================
// 404 HANDLER
// ========================================
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
    path: req.originalUrl,
  });
});

// ========================================
// GLOBAL ERROR HANDLER
// ========================================
app.use((error, req, res, next) => {
  console.error("❌ Server Error:", error.message);

  res.status(error.status || 500).json({
    success: false,
    message: error.message || "Internal Server Error",
  });
});

// ========================================
// START SERVER
// ========================================
async function startServer() {
  try {
    // 1. Connect MongoDB
    await connectDB();

    // 2. Initialize Product Indexes
    await initializeProductIndexes();

    // 3. Initialize Wishlist Indexes
    await initializeWishlistIndexes();

    // 4. Start Express Server
    app.listen(PORT, () => {
      console.log("-----------------------------------");
      console.log("VELOR OUTFITS BACKEND");
      console.log(`Server running on port: ${PORT}`);
      console.log("Allowed CORS origins:");

      allowedOrigins.forEach((origin) => {
        console.log(`- ${origin}`);
      });

      console.log("-----------------------------------");
    });
  } catch (error) {
    console.error("❌ Server failed to start:", error.message);
    process.exit(1);
  }
}

startServer();
