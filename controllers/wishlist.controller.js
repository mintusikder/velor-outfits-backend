
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

// ========================================
// GET AUTHENTICATED USER ID
// ========================================
function getAuthenticatedUserId(req) {
  const user = req.user;

  const id =
    user?.id ||
    user?._id ||
    user?.userId ||
    user?.sub;

  return id ? String(id) : null;
}

// ========================================
// INITIALIZE WISHLIST INDEXES
// ========================================
export const initializeWishlistIndexes = async () => {
  try {
    const db = getDB();

    await db.collection("wishlists").createIndex(
      { userId: 1 },
      {
        unique: true,
        name: "wishlist_userId_unique",
      }
    );

    console.log("Wishlist indexes initialized successfully.");
  } catch (error) {
    console.error(
      "Wishlist index initialization error:",
      error.message
    );

    throw error;
  }
};

// ========================================
// GET USER WISHLIST
// GET /api/v1/wishlist
// ========================================
export const getWishlist = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const db = getDB();

    const wishlistCollection = db.collection("wishlists");
    const productsCollection = db.collection("products");

    const wishlist = await wishlistCollection.findOne({
      userId,
    });

    // Empty wishlist
    if (!wishlist || !Array.isArray(wishlist.productIds)) {
      return res.status(200).json({
        success: true,
        message: "Wishlist fetched successfully.",
        wishlist: {
          productIds: [],
          products: [],
          totalItems: 0,
        },
      });
    }

    // Convert IDs to strings
    const productIds = wishlist.productIds.map(String);

    // Validate MongoDB IDs
    const validObjectIds = productIds
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    // Fetch products
    const productsFromDB = validObjectIds.length
      ? await productsCollection
          .find({
            _id: { $in: validObjectIds },
          })
          .toArray()
      : [];

    // Create product lookup map
    const productMap = new Map(
      productsFromDB.map((product) => [
        String(product._id),
        product,
      ])
    );

    // Preserve wishlist ordering
    const orderedProducts = productIds
      .map((id) => productMap.get(id))
      .filter(Boolean);

    return res.status(200).json({
      success: true,
      message: "Wishlist fetched successfully.",
      wishlist: {
        productIds,
        products: orderedProducts,
        totalItems: orderedProducts.length,
      },
    });
  } catch (error) {
    console.error("Get wishlist error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch wishlist.",
    });
  }
};

// ========================================
// ADD PRODUCT TO WISHLIST
// POST /api/v1/wishlist/:productId
// ========================================
export const addToWishlist = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    const { productId } = req.params;

    // Authentication validation
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    // Product ID validation
    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const db = getDB();

    const productsCollection = db.collection("products");
    const wishlistCollection = db.collection("wishlists");

    // Find product
    const product = await productsCollection.findOne({
      _id: new ObjectId(productId),
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    // Product availability validation
    if (product.status && product.status !== "active") {
      return res.status(400).json({
        success: false,
        message: "This product is currently unavailable.",
      });
    }

    // ========================================
    // ADD PRODUCT TO WISHLIST
    // ========================================
    const now = new Date();

    await wishlistCollection.updateOne(
      { userId },
      {
        $setOnInsert: {
          userId,
          createdAt: now,
        },
        $set: {
          updatedAt: now,
        },
        $addToSet: {
          productIds: String(product._id),
        },
      },
      { upsert: true }
    );

    // Get updated wishlist
    const updatedWishlist = await wishlistCollection.findOne({
      userId,
    });

    const productIds = updatedWishlist?.productIds || [];

    return res.status(200).json({
      success: true,
      message: "Product added to wishlist successfully.",
      wishlist: {
        productIds,
        totalItems: productIds.length,
      },
    });
  } catch (error) {
    // Handle concurrent upsert race with unique index
    if (error?.code === 11000) {
      try {
        const userId = getAuthenticatedUserId(req);
        const { productId } = req.params;
        const db = getDB();

        await db.collection("wishlists").updateOne(
          { userId },
          {
            $addToSet: {
              productIds: String(productId),
            },
            $set: {
              updatedAt: new Date(),
            },
          }
        );

        const updatedWishlist = await db
          .collection("wishlists")
          .findOne({ userId });

        const productIds = updatedWishlist?.productIds || [];

        return res.status(200).json({
          success: true,
          message: "Product added to wishlist successfully.",
          wishlist: {
            productIds,
            totalItems: productIds.length,
          },
        });
      } catch (retryError) {
        console.error(
          "Add wishlist retry error:",
          retryError
        );
      }
    }

    console.error("Add wishlist error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to add product to wishlist.",
    });
  }
};

// ========================================
// REMOVE PRODUCT FROM WISHLIST
// DELETE /api/v1/wishlist/:productId
// ========================================
export const removeFromWishlist = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    const { productId } = req.params;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const db = getDB();

    const wishlistCollection = db.collection("wishlists");

    await wishlistCollection.updateOne(
      { userId },
      {
        $pull: {
          productIds: String(productId),
        },
        $set: {
          updatedAt: new Date(),
        },
      }
    );

    const wishlist = await wishlistCollection.findOne({
      userId,
    });

    const productIds = wishlist?.productIds || [];

    return res.status(200).json({
      success: true,
      message: "Product removed from wishlist.",
      wishlist: {
        productIds,
        totalItems: productIds.length,
      },
    });
  } catch (error) {
    console.error("Remove wishlist error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to remove product from wishlist.",
    });
  }
};

// ========================================
// CLEAR ENTIRE WISHLIST
// DELETE /api/v1/wishlist
// ========================================
export const clearWishlist = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const db = getDB();

    await db.collection("wishlists").updateOne(
      { userId },
      {
        $set: {
          productIds: [],
          updatedAt: new Date(),
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "Wishlist cleared successfully.",
      wishlist: {
        productIds: [],
        products: [],
        totalItems: 0,
      },
    });
  } catch (error) {
    console.error("Clear wishlist error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to clear wishlist.",
    });
  }
};
