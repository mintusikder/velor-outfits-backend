
import { ObjectId } from "mongodb";

import { getDB } from "../config/db.js";
import { uploadImagesToImgBB } from "../services/imgbb.service.js";

import {
  validateProduct,
  generateSlug,
} from "../products/product.validation.js";

// ========================================
// HELPERS
// ========================================

function parsePositiveInteger(value, fallback, max = 100) {
  const number = Number(value);

  if (!Number.isInteger(number) || number < 1) {
    return fallback;
  }

  return Math.min(number, max);
}

function isValidObjectId(id) {
  return typeof id === "string" && ObjectId.isValid(id);
}

function handleDuplicateKey(error, res) {
  if (error?.code === 11000) {
    const field =
      Object.keys(error.keyPattern || {})[0] || "field";

    return res.status(409).json({
      success: false,
      message: `A product with this ${field} already exists.`,
    });
  }

  return null;
}

// Parse product payload from JSON or multipart form-data
function parseProductPayload(req) {
  let payload = req.body;

  if (typeof req.body?.product === "string") {
    try {
      payload = JSON.parse(req.body.product);
    } catch {
      return {
        valid: false,
        message: "Invalid product JSON data.",
      };
    }
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return {
      valid: false,
      message: "Invalid product data.",
    };
  }

  return {
    valid: true,
    payload,
  };
}

// Normalize product images
function normalizeImages(images = []) {
  if (!Array.isArray(images)) {
    return [];
  }

  return images
    .map((image) => {
      if (typeof image === "string") {
        return {
          url: image,
          publicId: null,
          viewerUrl: null,
          thumbnailUrl: null,
        };
      }

      return {
        url: image?.url || image?.imageUrl || "",
        publicId: image?.publicId || null,
        viewerUrl: image?.viewerUrl || null,
        thumbnailUrl: image?.thumbnailUrl || null,
      };
    })
    .filter((image) => image.url);
}

// Normalize numeric fields
function normalizeProductNumbers(payload) {
  const normalized = { ...payload };

  if (
    normalized.price === "" ||
    normalized.price === null ||
    normalized.price === undefined
  ) {
    normalized.price = NaN;
  } else {
    normalized.price = Number(normalized.price);
  }

  if (
    normalized.salePrice === "" ||
    normalized.salePrice === null ||
    normalized.salePrice === undefined
  ) {
    normalized.salePrice = null;
  } else {
    normalized.salePrice = Number(normalized.salePrice);
  }

  if (
    normalized.stock === "" ||
    normalized.stock === null ||
    normalized.stock === undefined
  ) {
    normalized.stock = 0;
  } else {
    normalized.stock = Number(normalized.stock);
  }

  return normalized;
}

// ========================================
// CREATE PRODUCT (ADMIN)
// POST /api/v1/products
// ========================================

export async function createProduct(req, res, next) {
  try {
    // 1. Parse Payload
    const parsed = parseProductPayload(req);

    if (!parsed.valid) {
      return res.status(400).json({
        success: false,
        message: parsed.message,
      });
    }

    let payload = normalizeProductNumbers(parsed.payload);

    // 2. Validate
    const validation = validateProduct(payload);

    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: "Product validation failed.",
        errors: validation.errors,
      });
    }

    // 3. MongoDB
    const db = getDB();
    const products = db.collection("products");

    // 4. Normalize SKU
    const sku = payload.sku.trim().toUpperCase();

    const existingSKU = await products.findOne({ sku });

    if (existingSKU) {
      return res.status(409).json({
        success: false,
        message: "A product with this SKU already exists.",
      });
    }

    // 5. Generate slug
    const baseSlug = generateSlug(payload.name);
    const slug = `${baseSlug}-${generateSlug(sku)}`;

    const existingSlug = await products.findOne({ slug });

    if (existingSlug) {
      return res.status(409).json({
        success: false,
        message: "A product with this slug already exists.",
      });
    }

    // 6. Upload Images
    const files = req.files || [];

    let uploadedImages = [];

    if (files.length > 0) {
      uploadedImages = await uploadImagesToImgBB(files);
    }

    const existingImages = normalizeImages(payload.images || []);

    const images = [
      ...existingImages,
      ...uploadedImages.map((image) => ({
        url: image.url,
        publicId: image.publicId || null,
        viewerUrl: image.viewerUrl || null,
        thumbnailUrl: image.thumbnailUrl || null,
      })),
    ];

    // 7. Product Document
    const product = {
      name: payload.name.trim(),
      slug,
      sku,

      description: payload.description || "",
      category: payload.category.trim(),
      brand: payload.brand || "VELOR OUTFITS",

      price: payload.price,
      salePrice: payload.salePrice,

      images,

      sizes: payload.sizes || [],
      colors: payload.colors || [],
      variants: payload.variants || [],

      stock: payload.stock ?? 0,

      status: payload.status || "draft",
      featured: payload.featured ?? false,

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // 8. Insert
    const result = await products.insertOne(product);

    return res.status(201).json({
      success: true,
      message: "Product created successfully.",
      data: {
        ...product,
        _id: result.insertedId,
      },
    });
  } catch (error) {
    const duplicateResponse = handleDuplicateKey(error, res);

    if (duplicateResponse) {
      return duplicateResponse;
    }

    next(error);
  }
}

// ========================================
// GET ALL PUBLIC PRODUCTS
// GET /api/v1/products
// ========================================


export async function getAllProducts(req, res, next) {
  try {
    const db = getDB();
    const collection = db.collection("products");

    const {
      category,
      search,
      minPrice,
      maxPrice,
      sort = "newest",
      page = 1,
      limit = 12,
      featured,
    } = req.query;

    // ========================================
    // PAGINATION
    // ========================================

    const currentPage = parsePositiveInteger(page, 1);
    const pageLimit = parsePositiveInteger(limit, 12, 100);
    const skip = (currentPage - 1) * pageLimit;

    // ========================================
    // FILTER
    // ========================================

    const filter = {
      status: "active",
    };

    // ========================================
    // CATEGORY FILTER
    // ========================================

    if (category && category.trim()) {
      const categoryText = category.trim().toLowerCase();

      // Category aliases
      const categoryAliases = {
        shirt: ["shirt", "shirts", "t-shirt", "t-shirts", "tee", "tees"],
        shirts: ["shirt", "shirts", "t-shirt", "t-shirts", "tee", "tees"],
        "t-shirt": ["shirt", "shirts", "t-shirt", "t-shirts", "tee", "tees"],
        "t-shirts": ["shirt", "shirts", "t-shirt", "t-shirts", "tee", "tees"],
        tee: ["shirt", "shirts", "t-shirt", "t-shirts", "tee", "tees"],
        tees: ["shirt", "shirts", "t-shirt", "t-shirts", "tee", "tees"],

        pant: ["pant", "pants", "trouser", "trousers", "jean", "jeans"],
        pants: ["pant", "pants", "trouser", "trousers", "jean", "jeans"],
        trouser: ["pant", "pants", "trouser", "trousers", "jean", "jeans"],
        trousers: ["pant", "pants", "trouser", "trousers", "jean", "jeans"],
        jean: ["pant", "pants", "trouser", "trousers", "jean", "jeans"],
        jeans: ["pant", "pants", "trouser", "trousers", "jean", "jeans"],
      };

      const aliases =
        categoryAliases[categoryText] || [categoryText];

      // Match all possible category name variations
      const categoryRegex = aliases
        .map((name) =>
          name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        )
        .join("|");

      filter.category = {
        $regex: `^(?:${categoryRegex})$`,
        $options: "i",
      };
    }

    // ========================================
    // FEATURED FILTER
    // ========================================

    if (featured === "true") {
      filter.featured = true;
    }

    // ========================================
    // SEARCH FILTER
    // ========================================

    if (search && search.trim()) {
      const searchText = search.trim();

      // Prevent regex injection
      const safeSearch = searchText.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      const searchRegex = new RegExp(safeSearch, "i");

      filter.$or = [
        { name: searchRegex },
        { description: searchRegex },
        { category: searchRegex },
        { sku: searchRegex },
        { brand: searchRegex },
      ];
    }

    // ========================================
    // PRICE FILTER
    // ========================================

    const min = minPrice !== undefined ? Number(minPrice) : null;
    const max = maxPrice !== undefined ? Number(maxPrice) : null;

    if (minPrice !== undefined && minPrice !== "") {
      if (!Number.isFinite(min) || min < 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid minimum price.",
        });
      }
    }

    if (maxPrice !== undefined && maxPrice !== "") {
      if (!Number.isFinite(max) || max < 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid maximum price.",
        });
      }
    }

    if (min !== null || max !== null) {
      filter.price = {};

      if (min !== null && minPrice !== "") {
        filter.price.$gte = min;
      }

      if (max !== null && maxPrice !== "") {
        filter.price.$lte = max;
      }
    }

    if (
      min !== null &&
      max !== null &&
      minPrice !== "" &&
      maxPrice !== "" &&
      min > max
    ) {
      return res.status(400).json({
        success: false,
        message: "Minimum price cannot be greater than maximum price.",
      });
    }

    // ========================================
    // SORTING
    // ========================================

    const sortOptions = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      priceLow: { _effectivePrice: 1, createdAt: -1 },
      priceHigh: { _effectivePrice: -1, createdAt: -1 },
      name: { name: 1 },
    };

    const selectedSort =
      sortOptions[sort] || sortOptions.newest;

    // ========================================
    // AGGREGATION PIPELINE
    // ========================================

    const pipeline = [
      {
        $match: filter,
      },

      // Effective price:
      // Sale price if valid, otherwise regular price.
      {
        $addFields: {
          _effectivePrice: {
            $cond: [
              {
                $and: [
                  { $gt: ["$salePrice", 0] },
                  { $lt: ["$salePrice", "$price"] },
                ],
              },
              "$salePrice",
              "$price",
            ],
          },
        },
      },

      // Sorting
      {
        $sort: selectedSort,
      },

      // Pagination
      {
        $skip: skip,
      },

      {
        $limit: pageLimit,
      },

      // Remove temporary field
      {
        $project: {
          _effectivePrice: 0,
        },
      },
    ];

    // ========================================
    // DATABASE REQUEST
    // ========================================

    const [data, total] = await Promise.all([
      collection.aggregate(pipeline).toArray(),
      collection.countDocuments(filter),
    ]);

    const totalPages = Math.max(
      Math.ceil(total / pageLimit),
      1
    );

    // ========================================
    // RESPONSE
    // ========================================

    return res.status(200).json({
      success: true,
      message: "Products fetched successfully.",
      products: data,
      pagination: {
        page: currentPage,
        limit: pageLimit,
        total,
        totalPages,
      },
    });
  } catch (error) {
    console.error("Get all products error:", error);

    next(error);
  }
}


// ========================================
// GET ALL PRODUCTS FOR ADMIN
// GET /api/v1/products/admin/all
// ========================================

export async function getAdminProducts(req, res, next) {
  try {
    const db = getDB();
    const products = db.collection("products");

    const page = parsePositiveInteger(req.query.page, 1);
    const limit = parsePositiveInteger(req.query.limit, 20, 100);
    const skip = (page - 1) * limit;

    const filter = {};

    // Status Filter
    if (req.query.status) {
      filter.status = req.query.status;
    }

    // Category Filter
    if (req.query.category) {
      filter.category = req.query.category;
    }

    // Search
    if (req.query.search?.trim()) {
      const search = req.query.search.trim();

      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { sku: { $regex: search, $options: "i" } },
        { category: { $regex: search, $options: "i" } },
      ];
    }

    const [data, total] = await Promise.all([
      products
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),

      products.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Admin products fetched successfully.",
      products: data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    next(error);
  }
}

// ========================================
// GET SINGLE PUBLIC PRODUCT
// GET /api/v1/products/:id
// ========================================

export async function getSingleProduct(req, res, next) {
  try {
    const db = getDB();
    const products = db.collection("products");

    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await products.findOne({
      _id: new ObjectId(id),
      status: "active",
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product fetched successfully.",
      product,
    });
  } catch (error) {
    next(error);
  }
}

// ========================================
// GET SINGLE PRODUCT FOR ADMIN
// GET /api/v1/products/admin/:id
// ========================================

export async function getAdminSingleProduct(req, res, next) {
  try {
    const db = getDB();
    const products = db.collection("products");

    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const product = await products.findOne({
      _id: new ObjectId(id),
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Admin product fetched successfully.",
      product,
    });
  } catch (error) {
    next(error);
  }
}

// ========================================
// UPDATE PRODUCT (ADMIN)
// PATCH /api/v1/products/:id
// ========================================

export async function updateProduct(req, res, next) {
  try {
    const db = getDB();
    const products = db.collection("products");

    const { id } = req.params;

    // 1. Validate ID
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const productId = new ObjectId(id);

    // 2. Find existing product
    const existingProduct = await products.findOne({
      _id: productId,
    });

    if (!existingProduct) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    // 3. Parse FormData / JSON payload
    const parsed = parseProductPayload(req);

    if (!parsed.valid) {
      return res.status(400).json({
        success: false,
        message: parsed.message,
      });
    }

    let payload = normalizeProductNumbers(parsed.payload);

    // 4. Collect allowed fields
    const allowedFields = [
      "name",
      "sku",
      "description",
      "category",
      "brand",
      "price",
      "salePrice",
      "sizes",
      "colors",
      "variants",
      "stock",
      "status",
      "featured",
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (payload[field] !== undefined) {
        updates[field] = payload[field];
      }
    }

    // 5. Normalize text fields
    if (updates.name !== undefined) {
      updates.name = String(updates.name).trim();
    }

    if (updates.sku !== undefined) {
      updates.sku = String(updates.sku).trim().toUpperCase();
    }

    if (updates.category !== undefined) {
      updates.category = String(updates.category).trim();
    }

    if (updates.brand !== undefined) {
      updates.brand = String(updates.brand).trim();
    }

    if (updates.description !== undefined) {
      updates.description = String(updates.description);
    }

    // 6. SKU duplicate check
    if (updates.sku) {
      const duplicateSKU = await products.findOne({
        sku: updates.sku,
        _id: { $ne: productId },
      });

      if (duplicateSKU) {
        return res.status(409).json({
          success: false,
          message: "A product with this SKU already exists.",
        });
      }
    }

    // 7. Slug update
    const finalName = updates.name || existingProduct.name;
    const finalSKU = updates.sku || existingProduct.sku;

    const nameChanged =
      updates.name &&
      updates.name !== existingProduct.name;

    const skuChanged =
      updates.sku &&
      updates.sku !== existingProduct.sku;

    if (nameChanged || skuChanged) {
      const slugBase = generateSlug(finalName);
      const slug = `${slugBase}-${generateSlug(finalSKU)}`;

      const duplicateSlug = await products.findOne({
        slug,
        _id: { $ne: productId },
      });

      if (duplicateSlug) {
        return res.status(409).json({
          success: false,
          message: "A product with this slug already exists.",
        });
      }

      updates.slug = slug;
    }

    // 8. Keep retained existing images
    let retainedImages;

    if (Array.isArray(payload.existingImages)) {
      retainedImages = normalizeImages(payload.existingImages);
    } else if (Array.isArray(payload.images)) {
      retainedImages = normalizeImages(payload.images);
    } else {
      retainedImages = normalizeImages(existingProduct.images || []);
    }

    // 9. Upload new images
    const files = req.files || [];

    if (retainedImages.length + files.length > 5) {
      return res.status(400).json({
        success: false,
        message: "You can have a maximum of 5 product images.",
      });
    }

    let uploadedImages = [];

    if (files.length > 0) {
      uploadedImages = await uploadImagesToImgBB(files);
    }

    // 10. Final images
    const finalImages = [
      ...retainedImages,
      ...uploadedImages.map((image) => ({
        url: image.url,
        publicId: image.publicId || null,
        viewerUrl: image.viewerUrl || null,
        thumbnailUrl: image.thumbnailUrl || null,
      })),
    ];

    updates.images = finalImages;

    // 11. Merge and validate
    const mergedProduct = {
      ...existingProduct,
      ...updates,
      images: finalImages,
    };

    const validation = validateProduct(mergedProduct);

    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: "Product validation failed.",
        errors: validation.errors,
      });
    }

    // 12. Update timestamp
    updates.updatedAt = new Date();

    // 13. Update MongoDB
    await products.updateOne(
      { _id: productId },
      {
        $set: updates,
      }
    );

    // 14. Fetch updated product
    const updatedProduct = await products.findOne({
      _id: productId,
    });

    return res.status(200).json({
      success: true,
      message: "Product updated successfully.",
      product: updatedProduct,
    });
  } catch (error) {
    const duplicateResponse = handleDuplicateKey(error, res);

    if (duplicateResponse) {
      return duplicateResponse;
    }

    next(error);
  }
}

// ========================================
// DELETE PRODUCT (ADMIN)
// DELETE /api/v1/products/:id
// ========================================

export async function deleteProduct(req, res, next) {
  try {
    const db = getDB();
    const products = db.collection("products");

    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
    }

    const result = await products.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
}
