
import { auth } from "../auth/auth.js";
import { fromNodeHeaders } from "better-auth/node";

export const verifyAuth = async (req, res, next) => {
  try {
    const sessionData = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!sessionData?.user || !sessionData?.session) {
      return res.status(401).json({
        success: false,
        message: "Authentication required. Please login.",
      });
    }

    req.user = sessionData.user;
    req.session = sessionData.session;

    next();
  } catch (error) {
    console.error("Session verification error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired session.",
    });
  }
};
