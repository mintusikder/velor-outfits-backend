
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { admin } from "better-auth/plugins";

import { connectDB, getMongoClient } from "../config/db.js";

// ========================================
// DATABASE CONNECTION
// ========================================
const db = await connectDB();
const client = getMongoClient();

// ========================================
// TRUSTED FRONTEND ORIGINS
// ========================================
const trustedOrigins = [
  "http://localhost:3000",
  "https://velor-outfits-frontend.vercel.app",
  process.env.CLIENT_URL,
]
  .filter(Boolean)
  .map((origin) => origin.replace(/\/$/, ""));

// Remove duplicate origins
const uniqueTrustedOrigins = [...new Set(trustedOrigins)];

// ========================================
// BETTER AUTH CONFIGURATION
// ========================================
export const auth = betterAuth({
  secret: process.env.BETTER_AUTH_SECRET,

  baseURL: process.env.BETTER_AUTH_URL,

  trustedOrigins: uniqueTrustedOrigins,

  // ========================================
  // MONGODB DATABASE
  // ========================================
  database: mongodbAdapter(db, {
    client,
  }),

  // ========================================
  // EMAIL & PASSWORD AUTHENTICATION
  // ========================================
  emailAndPassword: {
    enabled: true,
  },

  // ========================================
  // ADMIN PLUGIN
  // ========================================
  plugins: [
    admin({
      defaultRole: "user",
      adminRoles: ["admin"],
    }),
  ],
});
