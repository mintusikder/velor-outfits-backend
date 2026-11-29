
/**
 * Authentication middleware for required and optional Better Auth sessions.
 */
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth/auth.js";

export const verifyAuth = async (req, res, next) => {
  try {
    const sessionData = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!sessionData?.user || !sessionData?.session) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    req.user = sessionData.user;
    req.session = sessionData.session;

    return next();
  } catch (error) {
    console.error("Authentication error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify user session.",
    });
  }
};

/**
 * Allows guest checkout while attaching any valid Better Auth session.
 */
export const optionalAuth = async (req, res, next) => {
  try {
    const sessionData = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (sessionData?.user && sessionData?.session) {
      req.user = sessionData.user;
      req.session = sessionData.session;
    } else {
      req.user = null;
      req.session = null;
    }

    return next();
  } catch (error) {
    console.error("Optional authentication error:", error);

    // Do not silently convert authentication service
    // failures into guest requests.
    return res.status(500).json({
      success: false,
      message: "Unable to verify user session.",
    });
  }
};
