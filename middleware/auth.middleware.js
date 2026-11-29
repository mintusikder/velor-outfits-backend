
import { verifyAuth } from "./verifyAuth.js";
import { requireAdmin } from "./requireAdmin.js";

// Legacy names retained for existing route imports.
// These now use Better Auth Session, NOT JWT.
export const verifyToken = verifyAuth;
export const verifyAdmin = requireAdmin;
