
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

const VALID_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];

const formatOrderNumber = () => {
  const date = new Date();
  const datePart = date.toISOString().slice(0, 10).replaceAll("-", "");
  const randomPart = Math.floor(100000 + Math.random() * 900000);

  return `VEL-${datePart}-${randomPart}`;
};

const getProductId = (item) =>
  item?.productId ||
  item?.product?._id ||
  item?.product?.id ||
  item?._id ||
  item?.id ||
  null;

const getItemName = (item) =>
  item?.name ||
  item?.title ||
  item?.productName ||
  item?.product?.name ||
  item?.product?.title ||
  "Product";

const getItemImage = (item) =>
  item?.image ||
  item?.imageUrl ||
  item?.thumbnail ||
  item?.images?.[0] ||
  item?.product?.image ||
  item?.product?.images?.[0] ||
  "";

const getItemPrice = (item) =>
  Number(
    item?.salePrice ??
      item?.price ??
      item?.product?.salePrice ??
      item?.product?.price ??
      0
  );

const getItemQuantity = (item) =>
  Math.max(1, Math.floor(Number(item?.quantity ?? item?.qty ?? 1)));

const getItemSize = (item) =>
  item?.size || item?.selectedSize || item?.variant?.size || "";

const getItemColor = (item) =>
  item?.colorName ||
  item?.color ||
  item?.selectedColor ||
  item?.variant?.color ||
  "";

const calculateDeliveryCharge = (district) => {
  return String(district || "").trim().toLowerCase() === "dhaka"
    ? 80
    : 130;
};

// ========================================
// CREATE ORDER
// POST /api/v1/orders
// ========================================

export const createOrder = async (req, res) => {
  try {
    const db = getDB();

    const {
      customer,
      shippingAddress,
      items,
      deliveryType,
      deliveryCharge,
      paymentMethod,
      notes,
      couponCode,
      discount,
    } = req.body;

    if (!customer?.firstName?.trim()) {
      return res.status(400).json({
        success: false,
        message: "First name is required",
      });
    }

    if (!customer?.lastName?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Last name is required",
      });
    }

    if (!customer?.phone?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Phone number is required",
      });
    }

    if (!shippingAddress?.district?.trim()) {
      return res.status(400).json({
        success: false,
        message: "District is required",
      });
    }

    if (!shippingAddress?.address?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Delivery address is required",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Order must contain at least one product",
      });
    }

    if (paymentMethod !== "cod") {
      return res.status(400).json({
        success: false,
        message: "Currently only Cash on Delivery is available",
      });
    }

    const normalizedItems = items.map((item) => {
      const price = getItemPrice(item);
      const quantity = getItemQuantity(item);

      if (!Number.isFinite(price) || price <= 0) {
        throw new Error(`Invalid product price: ${getItemName(item)}`);
      }

      return {
        productId: getProductId(item),
        name: getItemName(item),
        image: getItemImage(item),
        price,
        quantity,
        size: getItemSize(item),
        color: getItemColor(item),
        lineTotal: price * quantity,
      };
    });

    const subtotal = normalizedItems.reduce(
      (sum, item) => sum + item.lineTotal,
      0
    );

    const district = shippingAddress.district.trim();

    // Backend calculates the delivery fee itself.
    const calculatedDeliveryCharge = calculateDeliveryCharge(district);

    // Coupon discount must not exceed subtotal.
    const safeDiscount = Math.max(
      0,
      Math.min(Number(discount) || 0, subtotal)
    );

    const total = subtotal - safeDiscount + calculatedDeliveryCharge;

    const order = {
      orderNumber: formatOrderNumber(),

      customer: {
        firstName: customer.firstName.trim(),
        lastName: customer.lastName.trim(),
        phone: customer.phone.trim(),
        email: customer.email?.trim() || "",
      },

      shippingAddress: {
        division: shippingAddress.division?.trim() || "",
        district,
        area: shippingAddress.area?.trim() || "",
        address: shippingAddress.address.trim(),
        postalCode: shippingAddress.postalCode?.trim() || "",
      },

      items: normalizedItems,

      deliveryType:
        deliveryType ||
        (district.toLowerCase() === "dhaka" ? "inside" : "outside"),

      deliveryCharge: calculatedDeliveryCharge,

      paymentMethod: "cod",

      couponCode: couponCode?.trim().toUpperCase() || "",
      discount: safeDiscount,

      notes: notes?.trim() || "",

      subtotal,
      total,

      status: "pending",

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("orders").insertOne(order);

    return res.status(201).json({
      success: true,
      message: "Order placed successfully",
      order: {
        ...order,
        _id: result.insertedId,
      },
    });
  } catch (error) {
    console.error("Create order error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Failed to place order",
    });
  }
};

// ========================================
// ADMIN — GET ORDERS
// GET /api/v1/orders/admin
// ========================================

export const getAllOrders = async (req, res) => {
  try {
    const db = getDB();

    const {
      status = "",
      search = "",
      page = 1,
      limit = 20,
    } = req.query;

    const pageNumber = Math.max(1, Number(page));
    const limitNumber = Math.min(100, Math.max(1, Number(limit)));

    const filter = {};

    if (status && VALID_STATUSES.includes(status)) {
      filter.status = status;
    }

    if (search) {
      filter.$or = [
        { orderNumber: { $regex: search, $options: "i" } },
        { "customer.firstName": { $regex: search, $options: "i" } },
        { "customer.lastName": { $regex: search, $options: "i" } },
        { "customer.phone": { $regex: search, $options: "i" } },
        { "customer.email": { $regex: search, $options: "i" } },
      ];
    }

    const collection = db.collection("orders");

    const [orders, total] = await Promise.all([
      collection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .toArray(),

      collection.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      orders,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: Math.ceil(total / limitNumber),
      },
    });
  } catch (error) {
    console.error("Get orders error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch orders",
    });
  }
};

// ========================================
// ADMIN — GET SINGLE ORDER
// GET /api/v1/orders/admin/:id
// ========================================

export const getOrderById = async (req, res) => {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const order = await db.collection("orders").findOne({
      _id: new ObjectId(id),
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    return res.status(200).json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Get order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch order",
    });
  }
};

// ========================================
// ADMIN — UPDATE ORDER STATUS
// PATCH /api/v1/orders/admin/:id/status
// ========================================

export const updateOrderStatus = async (req, res) => {
  try {
    const db = getDB();
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order status",
        allowedStatuses: VALID_STATUSES,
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

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order status updated",
      order: result,
    });
  } catch (error) {
    console.error("Update order status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update order status",
    });
  }
};

// ========================================
// ADMIN — DELETE ORDER
// DELETE /api/v1/orders/admin/:id
// ========================================

export const deleteOrder = async (req, res) => {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const result = await db.collection("orders").deleteOne({
      _id: new ObjectId(id),
    });

    if (!result.deletedCount) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Order deleted successfully",
    });
  } catch (error) {
    console.error("Delete order error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete order",
    });
  }
};
