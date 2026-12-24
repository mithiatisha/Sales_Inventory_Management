
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// =====================================
// CATEGORY MANAGEMENT
// =====================================

// GET: View all categories
router.get(
    "/categories",
    verifyToken,
    async (req, res) => {
        try {
            const [categories] = await db.query(
                "SELECT * FROM categories ORDER BY id DESC"
            );

            res.json({
                success: true,
                categories
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to fetch categories"
            });
        }
    }
);


// POST: Create category (Owner only)
router.post(
    "/categories",
    verifyToken,
    allowRoles("Owner"),
    async (req, res) => {
        try {
            const { name, description } = req.body;

            if (!name || !name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Category name is required"
                });
            }

            const [existing] = await db.query(
                "SELECT id FROM categories WHERE LOWER(name) = LOWER(?)",
                [name.trim()]
            );

            if (existing.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Category already exists"
                });
            }

            const [result] = await db.query(
                `INSERT INTO categories (name, description, status)
                 VALUES (?, ?, 'Active')`,
                [name.trim(), description || null]
            );

            res.status(201).json({
                success: true,
                message: "Category created successfully",
                categoryId: result.insertId
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to create category"
            });
        }
    }
);


// PUT: Update category (Owner only)
router.put(
    "/categories/:id",
    verifyToken,
    allowRoles("Owner"),
    async (req, res) => {
        try {
            const { name, description, status } = req.body;
            const id = req.params.id;

            if (!name || !name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Category name is required"
                });
            }

            if (status && !["Active", "Inactive"].includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid category status"
                });
            }

            const [existing] = await db.query(
                "SELECT id FROM categories WHERE id = ?",
                [id]
            );

            if (existing.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Category not found"
                });
            }

            const [duplicate] = await db.query(
                "SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id <> ?",
                [name.trim(), id]
            );

            if (duplicate.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Category name already exists"
                });
            }

            await db.query(
                `UPDATE categories
                 SET name = ?, description = ?, status = ?
                 WHERE id = ?`,
                [
                    name.trim(),
                    description || null,
                    status || "Active",
                    id
                ]
            );

            res.json({
                success: true,
                message: "Category updated successfully"
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to update category"
            });
        }
    }
);


// =====================================
// PRODUCT MANAGEMENT
// =====================================

// GET: View all products
router.get(
    "/",
    verifyToken,
    async (req, res) => {
        try {
            const [products] = await db.query(
                `SELECT
                    p.id,
                    p.category_id,
                    c.name AS category_name,
                    p.product_code,
                    p.name,
                    p.description,
                    p.purchase_price,
                    p.selling_price,
                    p.status,
                    p.created_at
                 FROM products p
                 LEFT JOIN categories c ON p.category_id = c.id
                 ORDER BY p.id DESC`
            );

            res.json({
                success: true,
                total: products.length,
                products
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to fetch products"
            });
        }
    }
);


// GET: View single product
router.get(
    "/:id",
    verifyToken,
    async (req, res) => {
        try {
            const [products] = await db.query(
                `SELECT p.*, c.name AS category_name
                 FROM products p
                 LEFT JOIN categories c ON p.category_id = c.id
                 WHERE p.id = ?`,
                [req.params.id]
            );

            if (products.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            res.json({
                success: true,
                product: products[0]
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to fetch product"
            });
        }
    }
);


// POST: Create new product (Owner and Employee)
// Owner and Employee দুজনই নতুন product তৈরি করতে পারবে.
// Employee হলে product তার নিজের branch-এর inventory-তে যুক্ত হবে।
router.post(
    "/",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {
        let connection;

        try {
            const {
                category_id,
                product_code,
                name,
                description,
                purchase_price,
                selling_price
            } = req.body;

            // Required fields check
            if (
                !category_id ||
                !product_code ||
                !name ||
                purchase_price === undefined ||
                selling_price === undefined
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide all required product information"
                });
            }

            // Price must be valid and cannot be negative
            const purchase = Number(purchase_price);
            const selling = Number(selling_price);

            if (
                !Number.isFinite(purchase) ||
                !Number.isFinite(selling) ||
                purchase < 0 ||
                selling < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Prices must be valid non-negative numbers"
                });
            }

            // Employee-এর branch ID JWT token থেকে নেওয়া হবে.
            // Request body থেকে branch ID নেওয়া হবে না,
            // যাতে Employee অন্য branch-এ product add করতে না পারে।
            let employeeBranchId = null;

            if (req.user.role === "Employee") {
                employeeBranchId = Number(req.user.branch_id);

                if (
                    !Number.isInteger(employeeBranchId) ||
                    employeeBranchId <= 0
                ) {
                    return res.status(403).json({
                        success: false,
                        message: "Your assigned branch could not be verified"
                    });
                }
            }

            // Only an active category can be used
            const [category] = await db.query(
                "SELECT id FROM categories WHERE id = ? AND status = 'Active'",
                [category_id]
            );

            if (category.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: "Please select an active category"
                });
            }

            // Check whether the product code already exists
            const [existing] = await db.query(
                "SELECT id FROM products WHERE product_code = ?",
                [product_code.trim().toUpperCase()]
            );

            if (existing.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Product code already exists"
                });
            }

            // Employee-এর assigned branch active কি না check
            if (req.user.role === "Employee") {
                const [branch] = await db.query(
                    "SELECT id FROM branches WHERE id = ? AND status = 'Active'",
                    [employeeBranchId]
                );

                if (branch.length === 0) {
                    return res.status(400).json({
                        success: false,
                        message: "Your assigned branch is not active"
                    });
                }
            }

            // Start database transaction
            // Product তৈরি এবং branch inventory entry একসঙ্গে সম্পন্ন হবে।
            connection = await db.getConnection();
            await connection.beginTransaction();

            // Insert new product into products table
            const [result] = await connection.query(
                `INSERT INTO products
                (
                    category_id,
                    product_code,
                    name,
                    description,
                    purchase_price,
                    selling_price,
                    status,
                    created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, 'Active', NOW())`,
                [
                    category_id,
                    product_code.trim().toUpperCase(),
                    name.trim(),
                    description || null,
                    purchase,
                    selling
                ]
            );

            const productId = result.insertId;

            // Employee-এর তৈরি product তার নিজের branch inventory-তে add হবে.
            // Initial quantity 0 রাখা হচ্ছে; পরে Stock Management থেকে quantity add করা যাবে।
            if (req.user.role === "Employee") {
                await connection.query(
                    `INSERT INTO branch_inventory
                    (branch_id, product_id, quantity, low_stock_limit)
                    VALUES (?, ?, 0, 5)`,
                    [employeeBranchId, productId]
                );
            }

            // Save all database changes
            await connection.commit();

            res.status(201).json({
                success: true,
                message: "Product created successfully",
                productId
            });

        } catch (error) {
            // Something goes wrong হলে সব changes rollback হবে
            if (connection) {
                await connection.rollback();
            }

            console.error("Create Product Error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to create product"
            });

        } finally {
            // Release database connection back to the pool
            if (connection) {
                connection.release();
            }
        }
    }
);

// PUT: Update product (Owner only)
router.put(
    "/:id",
    verifyToken,
    allowRoles("Owner"),
    async (req, res) => {
        try {
            const {
                category_id,
                product_code,
                name,
                description,
                purchase_price,
                selling_price,
                status
            } = req.body;

            const id = req.params.id;

            if (
                !category_id ||
                !product_code ||
                !name ||
                purchase_price === undefined ||
                selling_price === undefined
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide all required product information"
                });
            }

            const purchase = Number(purchase_price);
            const selling = Number(selling_price);

            if (
                !Number.isFinite(purchase) ||
                !Number.isFinite(selling) ||
                purchase < 0 ||
                selling < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product prices"
                });
            }

            if (status && !["Active", "Inactive"].includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product status"
                });
            }

            const [product] = await db.query(
                "SELECT id FROM products WHERE id = ?",
                [id]
            );

            if (product.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            const [category] = await db.query(
                "SELECT id FROM categories WHERE id = ?",
                [category_id]
            );

            if (category.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: "Category not found"
                });
            }

            const [duplicate] = await db.query(
                "SELECT id FROM products WHERE product_code = ? AND id <> ?",
                [product_code.trim().toUpperCase(), id]
            );

            if (duplicate.length > 0) {
                return res.status(409).json({
                    success: false,
                    message: "Product code already exists"
                });
            }

            await db.query(
                `UPDATE products
                 SET category_id = ?,
                     product_code = ?,
                     name = ?,
                     description = ?,
                     purchase_price = ?,
                     selling_price = ?,
                     status = ?
                 WHERE id = ?`,
                [
                    category_id,
                    product_code.trim().toUpperCase(),
                    name.trim(),
                    description || null,
                    purchase,
                    selling,
                    status || "Active",
                    id
                ]
            );

            res.json({
                success: true,
                message: "Product updated successfully"
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to update product"
            });
        }
    }
);


// PATCH: Change product status (Owner only)
router.patch(
    "/:id/status",
    verifyToken,
    allowRoles("Owner"),
    async (req, res) => {
        try {
            const { status } = req.body;

            if (!["Active", "Inactive"].includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Status must be Active or Inactive"
                });
            }

            const [result] = await db.query(
                "UPDATE products SET status = ? WHERE id = ?",
                [status, req.params.id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            res.json({
                success: true,
                message: "Product status updated successfully"
            });

        } catch (error) {
            console.error(error);
            res.status(500).json({
                success: false,
                message: "Failed to update product status"
            });
        }
    }
);

module.exports = router;
