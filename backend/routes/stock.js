
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// ======================================
// COMMON HELPER
// ======================================

// Employee always uses their assigned branch.
// Owner can select a branch or view all branches.
function getBranchId(req, requestedBranchId) {
    if (req.user.role === "Employee") {
        const branchId = Number(req.user.branch_id);

        return Number.isInteger(branchId) && branchId > 0
            ? branchId
            : -1;
    }

    if (requestedBranchId !== undefined && requestedBranchId !== "" &&
        requestedBranchId !== "all") {
        const branchId = Number(requestedBranchId);

        return Number.isInteger(branchId) && branchId > 0
            ? branchId
            : -1;
    }

    return null;
}

// ======================================
// GET: ALL STOCK / BRANCH-WISE STOCK
// Owner: All branches or selected branch
// Employee: Own branch only
// ======================================

router.get("/", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    try {
        const branchId = getBranchId(req, req.query.branch_id);

        let sql = `
            SELECT
                bi.id,
                bi.branch_id,
                b.name AS branch_name,
                bi.product_id,
                p.product_code,
                p.name AS product_name,
                c.name AS category_name,
                p.purchase_price,
                p.selling_price,
                bi.quantity,
                bi.low_stock_limit,
                bi.updated_at
            FROM branch_inventory bi
            JOIN products p ON bi.product_id = p.id
            JOIN categories c ON p.category_id = c.id
            JOIN branches b ON bi.branch_id = b.id
        `;

        const params = [];

        if (branchId !== null) {
            sql += " WHERE bi.branch_id = ?";
            params.push(branchId);
        }

        sql += " ORDER BY b.id, p.name";

        const [rows] = await db.query(sql, params);

        res.json({
            success: true,
            total: rows.length,
            stock: rows
        });

    } catch (error) {
        console.error("Get stock error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// ======================================
// GET: LOW STOCK PRODUCTS
// Owner: All branches or selected branch
// Employee: Own branch only
// ======================================

router.get("/low-stock", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    try {
        const branchId = getBranchId(req, req.query.branch_id);

        let sql = `
            SELECT
                bi.id,
                bi.branch_id,
                b.name AS branch_name,
                p.id AS product_id,
                p.product_code,
                p.name AS product_name,
                bi.quantity,
                bi.low_stock_limit
            FROM branch_inventory bi
            JOIN products p ON bi.product_id = p.id
            JOIN branches b ON bi.branch_id = b.id
            WHERE bi.quantity <= bi.low_stock_limit
        `;

        const params = [];

        if (branchId !== null) {
            sql += " AND bi.branch_id = ?";
            params.push(branchId);
        }

        sql += " ORDER BY bi.quantity ASC";

        const [rows] = await db.query(sql, params);

        res.json({
            success: true,
            total: rows.length,
            lowStock: rows
        });

    } catch (error) {
        console.error("Get low stock error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// ======================================
// POST: ADD STOCK
// Owner: Can add stock to any branch
// Employee: Can add stock to own branch only
// ======================================

router.post("/", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    const { product_id, quantity, low_stock_limit } = req.body;

    const branchId = getBranchId(req, req.body.branch_id);

    if (
        !branchId ||
        branchId === -1 ||
        !product_id ||
        !Number.isInteger(Number(quantity)) ||
        Number(quantity) <= 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Valid branch, product and positive quantity are required."
        });
    }

    if (
        req.user.role === "Owner" &&
        low_stock_limit !== undefined &&
        (!Number.isInteger(Number(low_stock_limit)) || Number(low_stock_limit) < 0)
    ) {
        return res.status(400).json({
            success: false,
            message: "Low stock limit must be a valid non-negative number."
        });
    }

    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Check active product
        const [products] = await connection.query(
            `SELECT id
             FROM products
             WHERE id = ? AND status = 'Active'`,
            [product_id]
        );

        if (!products.length) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Active product not found."
            });
        }

        // Check active branch
        const [branches] = await connection.query(
            `SELECT id
             FROM branches
             WHERE id = ? AND status = 'Active'`,
            [branchId]
        );

        if (!branches.length) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Active branch not found."
            });
        }

        // Employee cannot change low stock limit.
        const stockLimit = req.user.role === "Owner"
            ? (low_stock_limit ?? 5)
            : 5;

        await connection.query(
            `INSERT INTO branch_inventory
            (branch_id, product_id, quantity, low_stock_limit)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
            quantity = quantity + VALUES(quantity)`,
            [branchId, product_id, Number(quantity), stockLimit]
        );

        // Record stock movement
        await connection.query(
            `INSERT INTO stock_movements
            (branch_id, product_id, employee_id, movement_type, quantity, notes)
            VALUES (?, ?, ?, 'Stock In', ?, ?)`,
            [
                branchId,
                product_id,
                req.user.role === "Employee" ? req.user.id : null,
                Number(quantity),
                "Stock added"
            ]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: "Stock added successfully."
        });

    } catch (error) {
        await connection.rollback();

        console.error("Add stock error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });

    } finally {
        connection.release();
    }
});

// ======================================
// PUT: UPDATE STOCK QUANTITY
// Owner: Any branch + low stock limit
// Employee: Own branch quantity only
// ======================================

router.put("/:id", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    const { quantity, low_stock_limit } = req.body;

    if (
        quantity === undefined ||
        !Number.isInteger(Number(quantity)) ||
        Number(quantity) < 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Quantity must be a whole number (0 or more)."
        });
    }

    if (
        req.user.role === "Owner" &&
        low_stock_limit !== undefined &&
        (!Number.isInteger(Number(low_stock_limit)) || Number(low_stock_limit) < 0)
    ) {
        return res.status(400).json({
            success: false,
            message: "Low stock limit must be a valid non-negative number."
        });
    }

    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const [rows] = await connection.query(
            `SELECT *
             FROM branch_inventory
             WHERE id = ?
             FOR UPDATE`,
            [req.params.id]
        );

        if (!rows.length) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Stock record not found."
            });
        }

        const old = rows[0];

        // Employee can only update assigned branch stock.
        if (
            req.user.role === "Employee" &&
            Number(old.branch_id) !== Number(req.user.branch_id)
        ) {
            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "You cannot update another branch's stock."
            });
        }

        const newQuantity = Number(quantity);
        const difference = newQuantity - Number(old.quantity);

        // Only Owner can update low stock limit.
        const newLimit = req.user.role === "Owner"
            ? (low_stock_limit ?? old.low_stock_limit)
            : old.low_stock_limit;

        await connection.query(
            `UPDATE branch_inventory
             SET quantity = ?, low_stock_limit = ?
             WHERE id = ?`,
            [
                newQuantity,
                newLimit,
                req.params.id
            ]
        );

        // Save stock movement history
        if (difference !== 0) {
            await connection.query(
                `INSERT INTO stock_movements
                (branch_id, product_id, employee_id, movement_type, quantity, notes)
                VALUES (?, ?, ?, 'Adjustment', ?, ?)`,
                [
                    old.branch_id,
                    old.product_id,
                    req.user.role === "Employee" ? req.user.id : null,
                    Math.abs(difference),
                    `Stock adjusted by ${difference}`
                ]
            );
        }

        await connection.commit();

        res.json({
            success: true,
            message: "Stock updated successfully."
        });

    } catch (error) {
        await connection.rollback();

        console.error("Update stock error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });

    } finally {
        connection.release();
    }
});

// ======================================
// POST: TRANSFER STOCK BETWEEN BRANCHES
// OWNER ONLY
// ======================================

router.post("/transfer", verifyToken, allowRoles("Owner"), async (req, res) => {
    const {
        product_id,
        from_branch_id,
        to_branch_id,
        quantity
    } = req.body;

    if (
        !product_id ||
        !from_branch_id ||
        !to_branch_id ||
        Number(from_branch_id) === Number(to_branch_id) ||
        !Number.isInteger(Number(quantity)) ||
        Number(quantity) <= 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Please provide valid transfer information."
        });
    }

    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Check source stock
        const [source] = await connection.query(
            `SELECT *
             FROM branch_inventory
             WHERE branch_id = ? AND product_id = ?
             FOR UPDATE`,
            [from_branch_id, product_id]
        );

        if (!source.length || Number(source[0].quantity) < Number(quantity)) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: "Insufficient stock in source branch."
            });
        }

        // Check both branches are active
        const [branches] = await connection.query(
            `SELECT id
             FROM branches
             WHERE id IN (?, ?) AND status = 'Active'`,
            [from_branch_id, to_branch_id]
        );

        if (branches.length !== 2) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "One or both branches are not active."
            });
        }

        // Reduce source branch stock
        await connection.query(
            `UPDATE branch_inventory
             SET quantity = quantity - ?
             WHERE branch_id = ? AND product_id = ?`,
            [quantity, from_branch_id, product_id]
        );

        // Add destination branch stock
        await connection.query(
            `INSERT INTO branch_inventory
            (branch_id, product_id, quantity, low_stock_limit)
            VALUES (?, ?, ?, 5)
            ON DUPLICATE KEY UPDATE
            quantity = quantity + VALUES(quantity)`,
            [to_branch_id, product_id, quantity]
        );

        // Record stock out
        await connection.query(
            `INSERT INTO stock_movements
            (branch_id, product_id, employee_id, movement_type, quantity, notes)
            VALUES (?, ?, NULL, 'Stock Out', ?, ?)`,
            [
                from_branch_id,
                product_id,
                quantity,
                `Transfer to branch ${to_branch_id}`
            ]
        );

        // Record stock in
        await connection.query(
            `INSERT INTO stock_movements
            (branch_id, product_id, employee_id, movement_type, quantity, notes)
            VALUES (?, ?, NULL, 'Stock In', ?, ?)`,
            [
                to_branch_id,
                product_id,
                quantity,
                `Transfer from branch ${from_branch_id}`
            ]
        );

        await connection.commit();

        res.json({
            success: true,
            message: "Stock transferred successfully."
        });

    } catch (error) {
        await connection.rollback();

        console.error("Stock transfer error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });

    } finally {
        connection.release();
    }
});

// ======================================
// GET: STOCK MOVEMENT HISTORY
// OWNER ONLY
// ======================================

router.get("/log", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT
                sm.id,
                b.name AS branch_name,
                p.product_code,
                p.name AS product_name,
                sm.movement_type,
                sm.quantity,
                e.name AS employee_name,
                sm.notes,
                sm.movement_date
            FROM stock_movements sm
            JOIN branches b ON sm.branch_id = b.id
            JOIN products p ON sm.product_id = p.id
            LEFT JOIN employees e ON sm.employee_id = e.id
            ORDER BY sm.id DESC
            LIMIT 300
        `);

        res.json({
            success: true,
            total: rows.length,
            movements: rows
        });

    } catch (error) {
        console.error("Stock movement log error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

module.exports = router;
