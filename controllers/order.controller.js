
import { ObjectId } from "mongodb";
import { randomBytes } from "node:crypto";
import { getDB } from "../config/db.js";

// ========================================
// HELPERS
// ========================================

function generateOrderNumber() {
  const date = new Date();

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  const random = randomBytes(4).toString("hex").toUpperCase();

  return `VEL-${year}${month}${day}-${random}`;
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function normalizePhone(value) {
  return String(value ?? "").trim().replace(/\s+/g, "");
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getPagination(query, defaultLimit = 20, maxLimit = 100) {
  const requestedPage = Number.parseInt(query.page, 10);
  const requestedLimit = Number.parseInt(query.limit, 10);

  const page =
    Number.isInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;

  const limit =
    Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, maxLimit)
      : defaultLimit;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

function calculateDeliveryCharge(district) {
  return normalizeText(district).toLowerCase() === "dhaka"
    ? 80
    : 130;
}

function getProductPrice(product) {
  const price = Number(product.price);
  const salePrice = Number(product.salePrice);

  if (
    Number.isFinite(salePrice) &&
    salePrice > 0 &&
    Number.isFinite(price) &&
    salePrice < price
  ) {
    return salePrice;
  }

  return price;
}

// ========================================
// CUSTOMER ORDER OWNERSHIP
// ========================================

function getCustomerOrderFilter(user) {
  const userId = String(user?.id || user?._id || "");

  const conditions = [];

  // Orders linked directly to the authenticated user
  if (userId) {
    conditions.push({ userId });
  }

  // Legacy guest orders can be linked by verified email
  if (user?.email && user?.emailVerified === true) {
    const email = String(user.email).trim();

    conditions.push({
      "customer.email": {
        $regex: `^${escapeRegex(email)}$`,
        $options: "i",
      },
    });
  }

  // No ownership conditions means no orders can match
  if (conditions.length === 0) {
    return {
      _id: { $exists: false },
    };
  }

  return {
    $or: conditions,
  };
}

// ========================================
// CREATE ORDER
// POST /api/v1/orders
// Guest + Authenticated Checkout
// ========================================

export async function createOrder(req, res) {
  try {
    const db = getDB();

    const {
      customer,
      shippingAddress,
      items,
      paymentMethod = "cod",
      note = "",
    } = req.body || {};

    // ========================================
    // VALIDATION
    // ========================================

    if (!customer || typeof customer !== "object") {
      return res.status(400).json({
        success: false,
        message: "Customer information is required.",
      });
    }

    const customerName = normalizeText(
      customer.name || customer.fullName
    );

    const customerPhone = normalizePhone(customer.phone);

    const address =
      shippingAddress && typeof shippingAddress === "object"
        ? shippingAddress
        : {};

    const district = normalizeText(address.district);
    const city = normalizeText(address.city);

    const streetAddress = normalizeText(
      address.address || address.street || address.fullAddress
    );

    if (!customerName) {
      return res.status(400).json({
        success: false,
        message: "Customer name is required.",
      });
    }

    if (!customerPhone || customerPhone.length < 10) {
      return res.status(400).json({
        success: false,
        message: "A valid phone number is required.",
      });
    }

    if (!streetAddress || !district) {
      return res.status(400).json({
        success: false,
        message: "Shipping address and district are required.",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty.",
      });
    }

    if (items.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Too many products in one order.",
      });
    }

    if (paymentMethod !== "cod") {
      return res.status(400).json({
        success: false,
        message: "Currently only Cash on Delivery is supported.",
      });
    }

    // ========================================
    // FETCH PRODUCTS + VALIDATE STOCK
    // ========================================

    const normalizedItems = [];

    for (const item of items) {
      const productId = String(
        item.productId || item._id || item.id || ""
      );

      if (!ObjectId.isValid(productId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid product ID.",
        });
      }

      const quantity = Number(item.quantity);

      if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 100
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid product quantity.",
        });
      }

      const product = await db.collection("products").findOne({
        _id: new ObjectId(productId),
      });

      if (!product) {
        return res.status(404).json({
          success: false,
          message: "One of the products was not found.",
        });
      }

      if (product.status && product.status !== "active") {
        return res.status(400).json({
          success: false,
          message: `${product.name} is currently unavailable.`,
        });
      }

      const stock = Number(product.stock ?? 0);

      if (!Number.isFinite(stock) || quantity > stock) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${product.name}. Available: ${stock}`,
        });
      }

      // Server-side price
      const unitPrice = getProductPrice(product);

      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid price for ${product.name}.`,
        });
      }

      const originalPrice = Number(product.price);
      const salePrice = Number(product.salePrice);

      const firstImage = product.images?.[0];

      const image =
        typeof firstImage === "string"
          ? firstImage
          : firstImage?.url || "";

      normalizedItems.push({
        productId: product._id,
        name: product.name,
        slug: product.slug || "",
        sku: product.sku || "",
        image,

        price: Number.isFinite(originalPrice)
          ? originalPrice
          : unitPrice,

        salePrice:
          Number.isFinite(salePrice) && salePrice > 0
            ? salePrice
            : null,

        unitPrice,
        quantity,
        size: normalizeText(item.size),
        color: normalizeText(item.color),
        subtotal: unitPrice * quantity,
      });
    }

    // ========================================
    // CALCULATE TOTAL
    // ========================================

    const subtotal = normalizedItems.reduce(
      (total, item) => total + item.subtotal,
      0
    );

    const deliveryCharge = calculateDeliveryCharge(district);
    const total = subtotal + deliveryCharge;

    // ========================================
    // AUTHENTICATED USER
    // ========================================

    const authenticatedUser = req.user || null;

    const userId = authenticatedUser?.id
      ? String(authenticatedUser.id)
      : authenticatedUser?._id
        ? String(authenticatedUser._id)
        : null;

    const customerEmail = authenticatedUser?.email
      ? String(authenticatedUser.email).trim().toLowerCase()
      : normalizeText(customer.email).toLowerCase();

    // ========================================
    // CREATE ORDER DOCUMENT
    // ========================================

    const order = {
      orderNumber: generateOrderNumber(),

      customer: {
        name: customerName,
        phone: customerPhone,
        email: customerEmail,
      },

      shippingAddress: {
        address: streetAddress,
        district,
        city,
        postalCode: normalizeText(address.postalCode),
        area: normalizeText(address.area),
      },

      items: normalizedItems,

      pricing: {
        subtotal,
        deliveryCharge,
        discount: 0,
        total,
        currency: "BDT",
      },

      payment: {
        method: "cod",
        status: "unpaid",
      },

      status: "pending",

      note: normalizeText(note),

      // Better Auth customer ownership
      userId,

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // ========================================
    // SAVE TO DATABASE
    // ========================================

    const result = await db.collection("orders").insertOne(order);

    return res.status(201).json({
      success: true,
      message: "Order placed successfully!",
      order: {
        ...order,
        _id: result.insertedId,
      },
    });
  } catch (error) {
    console.error("Create order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to place order.",
    });
  }
}

// ========================================
// GET ALL ORDERS - ADMIN
// GET /api/v1/orders/admin
// ========================================

export async function getAllOrders(req, res) {
  try {
    const db = getDB();

    const { page, limit, skip } = getPagination(
      req.query,
      20,
      100
    );

    const filter = {};

    if (req.query.status) {
      filter.status = String(req.query.status);
    }

    if (req.query.search) {
      const search = escapeRegex(
        String(req.query.search).trim()
      );

      filter.$or = [
        {
          orderNumber: {
            $regex: search,
            $options: "i",
          },
        },
        {
          "customer.name": {
            $regex: search,
            $options: "i",
          },
        },
        {
          "customer.phone": {
            $regex: search,
            $options: "i",
          },
        },
      ];
    }

    const ordersCollection = db.collection("orders");

    const [orders, total] = await Promise.all([
      ordersCollection
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),

      ordersCollection.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      orders,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Get orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve orders.",
    });
  }
}

// ========================================
// GET SINGLE ORDER - ADMIN
// GET /api/v1/orders/admin/:id
// ========================================

export async function getOrderById(req, res) {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const order = await db.collection("orders").findOne({
      _id: new ObjectId(id),
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get order details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve order details.",
    });
  }
}

// ========================================
// UPDATE ORDER STATUS - ADMIN
// PATCH /api/v1/orders/admin/:id/status
// ========================================

export async function updateOrderStatus(req, res) {
  try {
    const db = getDB();
    const { id } = req.params;
    const { status } = req.body || {};

    const allowedStatuses = [
      "pending",
      "confirmed",
      "processing",
      "shipped",
      "delivered",
      "cancelled",
    ];

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status.",
        allowedStatuses,
      });
    }

    const result = await db.collection("orders").findOneAndUpdate(
      { _id: new ObjectId(id) },
      {
        $set: {
          status,
          updatedAt: new Date(),
        },
      },
      {
        returnDocument: "after",
      }
    );

    // MongoDB driver version compatibility
    const updatedOrder = result?.value ?? result;

    if (!updatedOrder) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order status updated successfully.",
      order: updatedOrder,
    });
  } catch (error) {
    console.error("Update order status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update order status.",
    });
  }
}

// ========================================
// DELETE ORDER - ADMIN
// DELETE /api/v1/orders/admin/:id
// ========================================

export async function deleteOrder(req, res) {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const result = await db.collection("orders").deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order deleted successfully.",
    });
  } catch (error) {
    console.error("Delete order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete order.",
    });
  }
}

// ========================================
// GET MY ORDERS - CUSTOMER
// GET /api/v1/orders/my-orders
// ========================================

export async function getMyOrders(req, res) {
  try {
    const db = getDB();

    const { page, limit, skip } = getPagination(
      req.query,
      10,
      50
    );

    const filter = getCustomerOrderFilter(req.user);

    // Optional status filter
    if (req.query.status) {
      filter.status = String(req.query.status);
    }

    const ordersCollection = db.collection("orders");

    const [orders, total] = await Promise.all([
      ordersCollection
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),

      ordersCollection.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      orders,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Get my orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your orders.",
    });
  }
}

// ========================================
// GET MY SINGLE ORDER - CUSTOMER
// GET /api/v1/orders/my-orders/:id
// ========================================

export async function getMyOrderById(req, res) {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID.",
      });
    }

    const ownershipFilter = getCustomerOrderFilter(req.user);

    const order = await db.collection("orders").findOne({
      _id: new ObjectId(id),
      ...ownershipFilter,
    });

    // Don't disclose whether another customer's order exists
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found.",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get my order details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve order details.",
    });
  }
}
