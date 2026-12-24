const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

router.use(verifyToken, allowRoles("Owner", "Employee"));

// ==========================================
// 1. HELPER FUNCTIONS
// ==========================================

async function getRows(sql, params = []) {
    const [rows] = await db.query(sql, params);
    return rows;
}

function getBranchId(req) {
    if (req.user.role === "Employee") {
        const id = Number(req.user.branch_id);
        return Number.isInteger(id) && id > 0 ? id : -1;
    }

    if (req.query.branch && req.query.branch !== "all") {
        const id = Number(req.query.branch);
        return Number.isInteger(id) && id > 0 ? id : -1;
    }

    return null;
}

function getFilters(req, alias = "s", dateColumn = "sale_date") {
    const conditions = [];
    const params = [];

    const branchId = getBranchId(req);

    if (branchId === -1) {
        conditions.push("1 = 0");
    } else if (branchId !== null) {
        conditions.push(`${alias}.branch_id = ?`);
        params.push(branchId);
    }

    if (dateColumn && req.query.from) {
        conditions.push(`DATE(${alias}.${dateColumn}) >= ?`);
        params.push(req.query.from);
    }

    if (dateColumn && req.query.to) {
        conditions.push(`DATE(${alias}.${dateColumn}) <= ?`);
        params.push(req.query.to);
    }

    return {
        sql: conditions.length ? "WHERE " + conditions.join(" AND ") : "",
        params
    };
}

function getPaymentFilters(req) {
    const conditions = [];
    const params = [];

    const branchId = getBranchId(req);

    if (branchId === -1) {
        conditions.push("1 = 0");
    } else if (branchId !== null) {
        conditions.push("s.branch_id = ?");
        params.push(branchId);
    }

    if (req.query.from) {
        conditions.push("DATE(p.payment_date) >= ?");
        params.push(req.query.from);
    }

    if (req.query.to) {
        conditions.push("DATE(p.payment_date) <= ?");
        params.push(req.query.to);
    }

    return {
        sql: conditions.length ? "WHERE " + conditions.join(" AND ") : "",
        params
    };
}

function getBranchOnlyFilters(req, alias = "bi") {
    const conditions = [];
    const params = [];

    const branchId = getBranchId(req);

    if (branchId === -1) {
        conditions.push("1 = 0");
    } else if (branchId !== null) {
        conditions.push(`${alias}.branch_id = ?`);
        params.push(branchId);
    }

    return {
        sql: conditions.length ? "WHERE " + conditions.join(" AND ") : "",
        params
    };
}

function sendError(res, error) {
    console.error("Reports API Error:", error);

    return res.status(500).json({
        success: false,
        message: "Failed to load report data.",
        error: process.env.NODE_ENV === "development"
            ? error.message
            : undefined
    });
}

function isCancelled(status) {
    return String(status || "").toLowerCase() === "cancelled";
}

// ==========================================
// 2. DASHBOARD REPORT
// GET /api/reports/dashboard
// ==========================================

router.get("/dashboard", async (req, res) => {
    try {
        const filters = getFilters(req, "s", "sale_date");

        const salesSummary = await getRows(
            `
            SELECT
                COUNT(*) AS salesCount,
                COALESCE(SUM(s.total_amount), 0) AS totalSales,

                COALESCE(SUM(
                    CASE WHEN s.payment_type = 'Cash'
                    THEN s.total_amount ELSE 0 END
                ), 0) AS cashSales,

                COALESCE(SUM(
                    CASE WHEN s.payment_type = 'EMI'
                    THEN s.total_amount ELSE 0 END
                ), 0) AS emiSales

            FROM sales s
            ${filters.sql}
            ${filters.sql ? "AND" : "WHERE"}
                LOWER(COALESCE(s.status, '')) <> 'cancelled'
            `,
            filters.params
        );

        const branchId = getBranchId(req);

        const branchConditions = [];
        const branchParams = [];

        if (branchId === -1) {
            branchConditions.push("1 = 0");
        } else if (branchId !== null) {
            branchConditions.push("b.id = ?");
            branchParams.push(branchId);
        }

        const branchWhere = branchConditions.length
            ? "WHERE " + branchConditions.join(" AND ")
            : "";

        const branchDateConditions = [
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'"
        ];
        const branchDateParams = [];

        if (req.query.from) {
            branchDateConditions.push("DATE(s.sale_date) >= ?");
            branchDateParams.push(req.query.from);
        }

        if (req.query.to) {
            branchDateConditions.push("DATE(s.sale_date) <= ?");
            branchDateParams.push(req.query.to);
        }

        const branchSales = await getRows(
            `
            SELECT
                b.id AS branch_id,
                b.name AS branch,
                COUNT(s.id) AS salesCount,
                COALESCE(SUM(s.total_amount), 0) AS totalSales

            FROM branches b

            LEFT JOIN sales s
                ON s.branch_id = b.id
                AND ${branchDateConditions.join(" AND ")}

            ${branchWhere}

            GROUP BY b.id, b.name
            ORDER BY b.name
            `,
            [...branchDateParams, ...branchParams]
        );

        const paymentFilters = getPaymentFilters(req);

        const paymentSummary = await getRows(
            `
            SELECT
                COALESCE(SUM(p.amount), 0) AS totalCollection
            FROM payments p
            JOIN sales s ON s.id = p.sale_id
            ${paymentFilters.sql}
            ${paymentFilters.sql ? "AND" : "WHERE"}
                LOWER(COALESCE(s.status, '')) <> 'cancelled'
            `,
            paymentFilters.params
        );

        const lowStockFilters = getBranchOnlyFilters(req, "bi");

        const lowStockConditions = [
            "bi.quantity <= bi.low_stock_limit"
        ];

        if (lowStockFilters.sql) {
            lowStockConditions.push(
                lowStockFilters.sql.replace(/^WHERE\s+/i, "")
            );
        }

        const lowStock = await getRows(
            `
            SELECT
                bi.id,
                bi.branch_id,
                b.name AS branch,
                p.product_code,
                p.name AS product_name,
                bi.quantity,
                bi.low_stock_limit

            FROM branch_inventory bi

            JOIN branches b ON b.id = bi.branch_id
            JOIN products p ON p.id = bi.product_id

            WHERE ${lowStockConditions.join(" AND ")}

            ORDER BY bi.quantity ASC
            `,
            lowStockFilters.params
        );

        const recentSales = await getRows(
            `
            SELECT
                s.id,
                s.invoice_number,
                s.sale_date,
                s.total_amount,
                s.payment_type,
                s.status,
                b.name AS branch,
                c.name AS customer_name

            FROM sales s

            LEFT JOIN branches b ON b.id = s.branch_id
            LEFT JOIN customers c ON c.id = s.customer_id

            ${filters.sql}
            ${filters.sql ? "AND" : "WHERE"}
                LOWER(COALESCE(s.status, '')) <> 'cancelled'

            ORDER BY s.sale_date DESC
            LIMIT 10
            `,
            filters.params
        );

        res.json({
            success: true,
            dashboard: {
                ...(salesSummary[0] || {}),
                totalCollection:
                    paymentSummary[0]?.totalCollection || 0
            },
            branchSales,
            lowStock,
            recentSales
        });

    } catch (error) {
        sendError(res, error);
    }
});

// ==========================================
// 3. SUMMARY REPORT
// GET /api/reports/summary
// ==========================================

router.get("/summary", async (req, res) => {
    try {
        const salesFilters = getFilters(req, "s", "sale_date");

        const salesSummary = await getRows(
            `
            SELECT
                COUNT(*) AS salesCount,
                COALESCE(SUM(s.total_amount), 0) AS totalSales,

                COALESCE(SUM(
                    CASE WHEN s.payment_type = 'Cash'
                    THEN s.total_amount ELSE 0 END
                ), 0) AS cashSales,

                COALESCE(SUM(
                    CASE WHEN s.payment_type = 'EMI'
                    THEN s.total_amount ELSE 0 END
                ), 0) AS emiSales,

                COALESCE(SUM(s.discount_amount), 0) AS totalDiscount

            FROM sales s
            ${salesFilters.sql}
            ${salesFilters.sql ? "AND" : "WHERE"}
                LOWER(COALESCE(s.status, '')) <> 'cancelled'
            `,
            salesFilters.params
        );

        const paymentFilters = getPaymentFilters(req);

        const paymentSummary = await getRows(
            `
            SELECT
                COALESCE(SUM(p.amount), 0) AS totalCollection,

                COALESCE(SUM(
                    CASE WHEN s.payment_type = 'EMI'
                    THEN p.amount ELSE 0 END
                ), 0) AS emiReceived

            FROM payments p
            JOIN sales s ON s.id = p.sale_id

            ${paymentFilters.sql}
            ${paymentFilters.sql ? "AND" : "WHERE"}
                LOWER(COALESCE(s.status, '')) <> 'cancelled'
            `,
            paymentFilters.params
        );

        res.json({
            success: true,
            summary: {
                ...(salesSummary[0] || {}),
                ...(paymentSummary[0] || {})
            }
        });

    } catch (error) {
        sendError(res, error);
    }
});
// ==========================================
// 4. SALES REPORT
// GET /api/reports/sales
// ==========================================

router.get("/sales", async (req, res) => {
    try {
        const filters = getFilters(req, "s", "sale_date");

        const conditions = filters.sql
            ? filters.sql + " AND LOWER(COALESCE(s.status, '')) <> 'cancelled'"
            : "WHERE LOWER(COALESCE(s.status, '')) <> 'cancelled'";

        const sales = await getRows(
            `
            SELECT
                s.id,
                s.invoice_number,
                s.sale_date,
                s.branch_id,
                b.name AS branch,

                s.customer_id,
                c.name AS customer_name,
                c.phone AS customer_phone,

                s.payment_type,
                s.subtotal,
                s.discount_amount,
                s.total_amount,
                s.paid_amount AS total_paid,
                s.due_amount,
                s.status,

                COALESCE(e.name, o.name, 'Owner') AS sold_by_name,

                -- Sale-এর product information
                GROUP_CONCAT(
                    DISTINCT p.name
                    ORDER BY p.name
                    SEPARATOR ', '
                ) AS product_name,

                -- Sale-এর product quantity
                COALESCE(SUM(si.quantity), 0) AS total_quantity

            FROM sales s

            LEFT JOIN branches b
                ON b.id = s.branch_id

            LEFT JOIN customers c
                ON c.id = s.customer_id

            LEFT JOIN employees e
                ON e.id = s.employee_id

            LEFT JOIN owner_accounts o
                ON o.id = s.owner_id

            LEFT JOIN sale_items si
                ON si.sale_id = s.id

            LEFT JOIN products p
                ON p.id = si.product_id

            ${conditions}

            GROUP BY
                s.id,
                s.invoice_number,
                s.sale_date,
                s.branch_id,
                b.name,
                s.customer_id,
                c.name,
                c.phone,
                s.payment_type,
                s.subtotal,
                s.discount_amount,
                s.total_amount,
                s.paid_amount,
                s.due_amount,
                s.status,
                e.name,
                o.name

            ORDER BY s.sale_date DESC
            `,
            filters.params
        );

        res.json({
            success: true,
            count: sales.length,
            sales
        });

    } catch (error) {
        sendError(res, error);
    }
});
// ==========================================
// 5. PAYMENT / COLLECTION REPORT
// GET /api/reports/payments
// ==========================================

router.get("/payments", async (req, res) => {
    try {
        const filters = getPaymentFilters(req);

        const conditions = filters.sql
            ? filters.sql + " AND LOWER(COALESCE(s.status, '')) <> 'cancelled'"
            : "WHERE LOWER(COALESCE(s.status, '')) <> 'cancelled'";

        const payments = await getRows(
            `
            SELECT
                p.id,
                p.sale_id,
                s.invoice_number,
                p.amount,
                p.payment_method,
                p.payment_date,
                p.received_by_employee_id,
                p.received_by_owner_id,

                COALESCE(e.name, o.name, 'Unknown') AS received_by_name,

                CASE
                    WHEN p.received_by_employee_id IS NOT NULL
                    THEN 'Employee'
                    ELSE 'Owner'
                END AS received_by_role,

                p.notes,
                s.payment_type,
                c.name AS customer_name,
                c.phone AS customer_phone,
                s.branch_id,
                b.name AS branch

            FROM payments p

            JOIN sales s ON s.id = p.sale_id
            LEFT JOIN employees e ON e.id = p.received_by_employee_id
            LEFT JOIN owner_accounts o ON o.id = p.received_by_owner_id
            LEFT JOIN customers c ON c.id = s.customer_id
            LEFT JOIN branches b ON b.id = s.branch_id

            ${conditions}

            ORDER BY p.payment_date DESC
            `,
            filters.params
        );

        res.json({
            success: true,
            count: payments.length,
            payments
        });

    } catch (error) {
        sendError(res, error);
    }
});

// ==========================================
// 6. STOCK REPORT
// GET /api/reports/stock
// ==========================================

router.get("/stock", async (req, res) => {
    try {
        const filters = getBranchOnlyFilters(req, "bi");

        const stock = await getRows(
            `
            SELECT
                bi.id AS inventory_id,
                bi.branch_id,
                b.name AS branch,
                p.id AS product_id,
                p.product_code,
                p.name AS product_name,
                p.category_id,
                p.purchase_price,
                p.selling_price,
                bi.quantity,
                bi.low_stock_limit,

                (bi.quantity * p.purchase_price) AS stockPurchaseValue,
                (bi.quantity * p.selling_price) AS stockSellingValue,

                CASE
                    WHEN bi.quantity <= 0 THEN 'Out of Stock'
                    WHEN bi.quantity <= bi.low_stock_limit THEN 'Low Stock'
                    ELSE 'In Stock'
                END AS stockStatus

            FROM branch_inventory bi
            JOIN branches b ON b.id = bi.branch_id
            JOIN products p ON p.id = bi.product_id

            ${filters.sql}

            ORDER BY b.name, p.name
            `,
            filters.params
        );

        res.json({
            success: true,
            count: stock.length,
            stock
        });

    } catch (error) {
        sendError(res, error);
    }
});

// ==========================================
// 7. EMI DUE REPORT
// GET /api/reports/emi-due
// ==========================================

router.get("/emi-due", async (req, res) => {
    try {
        const conditions = [
            "ei.amount > COALESCE(ei.paid_amount, 0)",
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'"
        ];

        const params = [];
        const branchId = getBranchId(req);

        if (branchId === -1) {
            conditions.push("1 = 0");
        } else if (branchId !== null) {
            conditions.push("s.branch_id = ?");
            params.push(branchId);
        }

        if (req.query.from) {
            conditions.push("DATE(ei.due_date) >= ?");
            params.push(req.query.from);
        }

        if (req.query.to) {
            conditions.push("DATE(ei.due_date) <= ?");
            params.push(req.query.to);
        }

        const installments = await getRows(
            `
            SELECT
                ei.id AS installment_id,
                ei.sale_id,
                ei.installment_number,
                ei.original_due_date,
                ei.due_date,
                ei.amount,
                ei.paid_amount,

                (ei.amount - COALESCE(ei.paid_amount, 0))
                    AS remaining_amount,

                ei.extension_count,
                ei.status AS installment_status,
                s.invoice_number,
                s.total_amount AS sale_total,
                c.name AS customer_name,
                c.phone AS customer_phone,
                c.address AS customer_address,
                b.name AS branch

            FROM emi_installments ei
            JOIN sales s ON s.id = ei.sale_id
            LEFT JOIN customers c ON c.id = s.customer_id
            LEFT JOIN branches b ON b.id = s.branch_id

            WHERE ${conditions.join(" AND ")}

            ORDER BY ei.due_date ASC
            `,
            params
        );

        const totalDue = installments.reduce(
            (sum, item) =>
                sum + Number(item.remaining_amount || 0),
            0
        );

        res.json({
            success: true,
            count: installments.length,
            totalDue,
            installments
        });

    } catch (error) {
        sendError(res, error);
    }
});

// ==========================================
// 8. BRANCH SUMMARY REPORT
// GET /api/reports/branches
// ==========================================

router.get("/branches", async (req, res) => {
    try {
        const branchId = getBranchId(req);

        const branchConditions = [];
        const branchParams = [];

        if (branchId === -1) {
            branchConditions.push("1 = 0");
        } else if (branchId !== null) {
            branchConditions.push("b.id = ?");
            branchParams.push(branchId);
        }

        const branchWhere = branchConditions.length
            ? "WHERE " + branchConditions.join(" AND ")
            : "";

        const branches = await getRows(
            `
            SELECT
                b.id AS branch_id,
                b.name AS branch
            FROM branches b
            ${branchWhere}
            ORDER BY b.name
            `,
            branchParams
        );

        const salesFilters = getFilters(req, "s", "sale_date");
        const paymentFilters = getPaymentFilters(req);

        const emiConditions = [
            "ei.amount > COALESCE(ei.paid_amount, 0)",
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'"
        ];
        const emiParams = [];

        if (branchId === -1) {
            emiConditions.push("1 = 0");
        } else if (branchId !== null) {
            emiConditions.push("s.branch_id = ?");
            emiParams.push(branchId);
        }

        if (req.query.from) {
            emiConditions.push("DATE(ei.due_date) >= ?");
            emiParams.push(req.query.from);
        }

        if (req.query.to) {
            emiConditions.push("DATE(ei.due_date) <= ?");
            emiParams.push(req.query.to);
        }

        const [salesRows, paymentRows, emiRows, stockRows] =
            await Promise.all([
                getRows(
                    `
                    SELECT
                        s.branch_id,
                        COUNT(*) AS salesCount,
                        COALESCE(SUM(s.total_amount), 0) AS totalSales,

                        COALESCE(SUM(
                            CASE WHEN s.payment_type = 'Cash'
                            THEN s.total_amount ELSE 0 END
                        ), 0) AS cashSales,

                        COALESCE(SUM(
                            CASE WHEN s.payment_type = 'EMI'
                            THEN s.total_amount ELSE 0 END
                        ), 0) AS emiSales

                    FROM sales s
                    ${salesFilters.sql}
                    ${salesFilters.sql ? "AND" : "WHERE"}
                        LOWER(COALESCE(s.status, '')) <> 'cancelled'

                    GROUP BY s.branch_id
                    `,
                    salesFilters.params
                ),

                getRows(
                    `
                    SELECT
                        s.branch_id,
                        COALESCE(SUM(p.amount), 0) AS totalCollection,

                        COALESCE(SUM(
                            CASE WHEN s.payment_type = 'EMI'
                            THEN p.amount ELSE 0 END
                        ), 0) AS emiReceived

                    FROM payments p
                    JOIN sales s ON s.id = p.sale_id

                    ${paymentFilters.sql}
                    ${paymentFilters.sql ? "AND" : "WHERE"}
                        LOWER(COALESCE(s.status, '')) <> 'cancelled'

                    GROUP BY s.branch_id
                    `,
                    paymentFilters.params
                ),

                getRows(
                    `
                    SELECT
                        s.branch_id,
                        COALESCE(SUM(
                            ei.amount - COALESCE(ei.paid_amount, 0)
                        ), 0) AS emiOutstanding

                    FROM emi_installments ei
                    JOIN sales s ON s.id = ei.sale_id

                    WHERE ${emiConditions.join(" AND ")}

                    GROUP BY s.branch_id
                    `,
                    emiParams
                ),

                getRows(
                    `
                    SELECT
                        branch_id,
                        COALESCE(SUM(quantity), 0) AS totalStock
                    FROM branch_inventory
                    ${branchId === -1
                        ? "WHERE 1 = 0"
                        : branchId !== null
                            ? "WHERE branch_id = ?"
                            : ""}
                    GROUP BY branch_id
                    `,
                    branchId !== null && branchId !== -1
                        ? [branchId]
                        : []
                )
            ]);

        const salesMap = new Map(
            salesRows.map(row => [Number(row.branch_id), row])
        );

        const paymentMap = new Map(
            paymentRows.map(row => [Number(row.branch_id), row])
        );

        const emiMap = new Map(
            emiRows.map(row => [Number(row.branch_id), row])
        );

        const stockMap = new Map(
            stockRows.map(row => [Number(row.branch_id), row])
        );

        const result = branches.map(branch => {
            const id = Number(branch.branch_id);
            const sales = salesMap.get(id) || {};
            const payments = paymentMap.get(id) || {};
            const emi = emiMap.get(id) || {};
            const stock = stockMap.get(id) || {};

            return {
                ...branch,
                salesCount: Number(sales.salesCount || 0),
                totalSales: Number(sales.totalSales || 0),
                cashSales: Number(sales.cashSales || 0),
                emiSales: Number(sales.emiSales || 0),
                totalCollection: Number(payments.totalCollection || 0),
                emiReceived: Number(payments.emiReceived || 0),
                emiOutstanding: Number(emi.emiOutstanding || 0),
                totalStock: Number(stock.totalStock || 0)
            };
        });

        const monthlyConditions = [];
        const monthlyParams = [];

        if (branchId === -1) {
            monthlyConditions.push("1 = 0");
        } else if (branchId !== null) {
            monthlyConditions.push("s.branch_id = ?");
            monthlyParams.push(branchId);
        }

        if (req.query.from) {
            monthlyConditions.push("DATE(p.payment_date) >= ?");
            monthlyParams.push(req.query.from);
        }

        if (req.query.to) {
            monthlyConditions.push("DATE(p.payment_date) <= ?");
            monthlyParams.push(req.query.to);
        }

        monthlyConditions.push(
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'"
        );

        const monthlyCollection = await getRows(
            `
            SELECT
                DATE_FORMAT(p.payment_date, '%Y-%m') AS month,
                b.name AS branch,
                COALESCE(SUM(p.amount), 0) AS collection

            FROM payments p
            JOIN sales s ON s.id = p.sale_id
            JOIN branches b ON b.id = s.branch_id

            WHERE ${monthlyConditions.join(" AND ")}

            GROUP BY
                DATE_FORMAT(p.payment_date, '%Y-%m'),
                b.id,
                b.name

            ORDER BY month DESC
            `,
            monthlyParams
        );

        res.json({
            success: true,
            branches: result,
            monthlyCollection
        });

    } catch (error) {
        sendError(res, error);
    }
});
// ==========================================
// 9. DAILY TRANSACTIONS
// GET /api/reports/daily-transactions
// ==========================================

router.get("/daily-transactions", async (req, res) => {
    try {
        // Selected date
        const date = req.query.date;

        if (!date) {
            return res.status(400).json({
                success: false,
                message: "Date is required."
            });
        }

        // Employee হলে JWT থেকে নিজের branch ID পাবে।
        // Owner হলে selected branch অথবা all branches পাবে।
        const branchId = getBranchId(req);

        // ======================================
        // SALE CONDITIONS
        // ======================================

        const saleConditions = [
            "DATE(s.sale_date) = ?",
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'"
        ];

        const saleParams = [date];

        // ======================================
        // PAYMENT CONDITIONS
        // ======================================

        const paymentConditions = [
            "DATE(p.payment_date) = ?",
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'",

            // Cash Sale-এর initial payment আলাদা
            // Payment transaction হিসেবে দেখাবে না।
            "LOWER(TRIM(COALESCE(s.payment_type, ''))) <> 'cash'"
        ];

        const paymentParams = [date];

        // ======================================
        // BRANCH FILTER
        // ======================================

        if (branchId === -1) {

            // Invalid branch হলে কোনো data দেখাবে না।
            saleConditions.push("1 = 0");
            paymentConditions.push("1 = 0");

        } else if (branchId !== null) {

            // নির্দিষ্ট branch-এর data দেখাবে।
            saleConditions.push("s.branch_id = ?");
            saleParams.push(branchId);

            paymentConditions.push("s.branch_id = ?");
            paymentParams.push(branchId);
        }

        // ======================================
        // 1. GET SALES TRANSACTIONS
        // ======================================

        const salesTransactions = await getRows(
            `
            SELECT
                s.id,
                s.invoice_number,
                s.sale_date,
                b.name AS branch,
                c.name AS customer_name,
                s.payment_type,
                s.total_amount,
                s.paid_amount,
                s.due_amount

            FROM sales s

            LEFT JOIN branches b
                ON b.id = s.branch_id

            LEFT JOIN customers c
                ON c.id = s.customer_id

            WHERE ${saleConditions.join(" AND ")}

            ORDER BY s.sale_date DESC
            `,
            saleParams
        );

        // ======================================
        // 2. GET PAYMENT TRANSACTIONS
        // ======================================

        const paymentTransactions = await getRows(
            `
            SELECT
                p.id,
                p.sale_id,
                s.invoice_number,
                p.payment_date,
                p.amount,
                p.payment_method,
                b.name AS branch,
                c.name AS customer_name

            FROM payments p

            JOIN sales s
                ON s.id = p.sale_id

            LEFT JOIN branches b
                ON b.id = s.branch_id

            LEFT JOIN customers c
                ON c.id = s.customer_id

            WHERE ${paymentConditions.join(" AND ")}

            ORDER BY p.payment_date DESC
            `,
            paymentParams
        );

        // ======================================
        // 3. CALCULATE TOTAL SALES
        // ======================================

        const salesTotal = salesTransactions.reduce(
            (sum, item) => {
                return sum + Number(item.total_amount || 0);
            },
            0
        );

        // ======================================
        // 4. CALCULATE PAYMENT COLLECTION
        // ======================================

        // EMI এবং অন্যান্য non-Cash Sale-এর
        // payment collection হিসাব করা হচ্ছে।
        const paymentCollection = paymentTransactions.reduce(
            (sum, item) => {
                return sum + Number(item.amount || 0);
            },
            0
        );

        // ======================================
        // 5. CALCULATE CASH SALE COLLECTION
        // ======================================

        // Cash Sale-এর initial paid amount
        // Payment table থেকে বাদ দেওয়া হয়েছে।
        // তাই sales table থেকে paid_amount যোগ করতে হবে।
        const cashSaleCollection = salesTransactions.reduce(
            (sum, item) => {

                const paymentType = String(
                    item.payment_type || ""
                ).trim().toLowerCase();

                if (paymentType === "cash") {
                    return sum + Number(item.paid_amount || 0);
                }

                return sum;
            },
            0
        );

        // ======================================
        // 6. FINAL COLLECTION
        // ======================================

        // Cash Sale + EMI Collection
        const collectionTotal =
            paymentCollection + cashSaleCollection;

        // ======================================
        // 7. SEND RESPONSE
        // ======================================

        res.json({
            success: true,

            summary: {
                salesCount: salesTransactions.length,
                totalSales: salesTotal,
                totalCollection: collectionTotal
            },

            salesTransactions,
            paymentTransactions
        });

    } catch (error) {
        sendError(res, error);
    }
});

// ==========================================
// 10. PROFIT & LOSS REPORT
// GET /api/reports/profit-loss
// ==========================================

router.get("/profit-loss", async (req, res) => {
    try {
        const filters = getFilters(req, "s", "sale_date");

        const conditions = [];

        if (filters.sql) {
            conditions.push(
                filters.sql.replace(/^WHERE\s+/i, "")
            );
        }

        conditions.push(
            "LOWER(COALESCE(s.status, '')) <> 'cancelled'"
        );

        const rows = await getRows(
            `
            SELECT
                s.id AS sale_id,
                s.sale_date,
                s.branch_id,
                b.name AS branch,

                si.product_id,
                pr.name AS product_name,
                pr.product_code,

                si.quantity,
                si.unit_price,
                si.purchase_price,
                si.discount_amount,
                si.total_price

            FROM sales s

            JOIN sale_items si ON si.sale_id = s.id

            LEFT JOIN branches b ON b.id = s.branch_id
            LEFT JOIN products pr ON pr.id = si.product_id

            WHERE ${conditions.join(" AND ")}

            ORDER BY s.sale_date DESC, pr.name ASC
            `,
            filters.params
        );

        let totalRevenue = 0;
        let completeRevenue = 0;
        let totalPurchaseCost = 0;
        let grossProfit = 0;
        let incompleteCostRevenue = 0;
        let incompleteCostItems = 0;
        let incompleteCostQuantity = 0;

        const productMap = new Map();
        const branchMap = new Map();
        const dateMap = new Map();

        rows.forEach(item => {
            const quantity = Number(item.quantity || 0);
            const revenue = Number(item.total_price || 0);
            const purchasePrice = Number(item.purchase_price || 0);

            const costIsKnown =
                Number.isFinite(purchasePrice) && purchasePrice > 0;

            const cost = costIsKnown
                ? purchasePrice * quantity
                : 0;

            const profit = costIsKnown
                ? revenue - cost
                : null;

            totalRevenue += revenue;

            if (costIsKnown) {
                completeRevenue += revenue;
                totalPurchaseCost += cost;
                grossProfit += profit;
            } else {
                incompleteCostRevenue += revenue;
                incompleteCostItems += 1;
                incompleteCostQuantity += quantity;
            }

            // Product aggregation
            const productKey = String(item.product_id);

            if (!productMap.has(productKey)) {
                productMap.set(productKey, {
                    product_id: item.product_id,
                    product_name: item.product_name || "Unknown Product",
                    product_code: item.product_code || "-",
                    quantity: 0,
                    totalRevenue: 0,
                    completeRevenue: 0,
                    purchaseCost: 0,
                    grossProfit: 0,
                    incompleteCostItems: 0,
                    incompleteCostRevenue: 0
                });
            }

            const product = productMap.get(productKey);

            product.quantity += quantity;
            product.totalRevenue += revenue;

            if (costIsKnown) {
                product.completeRevenue += revenue;
                product.purchaseCost += cost;
                product.grossProfit += profit;
            } else {
                product.incompleteCostItems += 1;
                product.incompleteCostRevenue += revenue;
            }

            // Branch aggregation
            const branchKey = String(item.branch_id);

            if (!branchMap.has(branchKey)) {
                branchMap.set(branchKey, {
                    branch_id: item.branch_id,
                    branch: item.branch || "Unknown Branch",
                    quantity: 0,
                    totalRevenue: 0,
                    completeRevenue: 0,
                    purchaseCost: 0,
                    grossProfit: 0,
                    incompleteCostItems: 0,
                    incompleteCostRevenue: 0
                });
            }

            const branch = branchMap.get(branchKey);

            branch.quantity += quantity;
            branch.totalRevenue += revenue;

            if (costIsKnown) {
                branch.completeRevenue += revenue;
                branch.purchaseCost += cost;
                branch.grossProfit += profit;
            } else {
                branch.incompleteCostItems += 1;
                branch.incompleteCostRevenue += revenue;
            }

            // Date aggregation
            const dateKey = item.sale_date
                ? String(item.sale_date).split("T")[0].split(" ")[0]
                : "Unknown Date";

            if (!dateMap.has(dateKey)) {
                dateMap.set(dateKey, {
                    date: dateKey,
                    quantity: 0,
                    totalRevenue: 0,
                    completeRevenue: 0,
                    purchaseCost: 0,
                    grossProfit: 0,
                    incompleteCostItems: 0,
                    incompleteCostRevenue: 0
                });
            }

            const daily = dateMap.get(dateKey);

            daily.quantity += quantity;
            daily.totalRevenue += revenue;

            if (costIsKnown) {
                daily.completeRevenue += revenue;
                daily.purchaseCost += cost;
                daily.grossProfit += profit;
            } else {
                daily.incompleteCostItems += 1;
                daily.incompleteCostRevenue += revenue;
            }
        });

        const roundMoney = value =>
            Math.round((Number(value) + Number.EPSILON) * 100) / 100;

        function normalizeRows(map) {
            return Array.from(map.values()).map(item => {
                Object.keys(item).forEach(key => {
                    if (
                        typeof item[key] === "number" &&
                        key !== "product_id" &&
                        key !== "branch_id"
                    ) {
                        item[key] = roundMoney(item[key]);
                    }
                });

                return item;
            });
        }

        const productBreakdown = normalizeRows(productMap)
            .sort((a, b) =>
                String(a.product_name).localeCompare(String(b.product_name))
            );

        const branchBreakdown = normalizeRows(branchMap)
            .sort((a, b) =>
                String(a.branch).localeCompare(String(b.branch))
            );

        const dailyBreakdown = normalizeRows(dateMap)
            .sort((a, b) => String(b.date).localeCompare(String(a.date)));

        const summary = {
            totalRevenue: roundMoney(totalRevenue),
            completeRevenue: roundMoney(completeRevenue),
            totalPurchaseCost: roundMoney(totalPurchaseCost),
            grossProfit: roundMoney(grossProfit),

            grossLoss: roundMoney(
                rows.reduce((sum, item) => {
                    const purchasePrice = Number(item.purchase_price || 0);
                    const quantity = Number(item.quantity || 0);
                    const revenue = Number(item.total_price || 0);

                    if (purchasePrice <= 0) return sum;

                    const itemProfit = revenue - (purchasePrice * quantity);

                    return itemProfit < 0
                        ? sum + Math.abs(itemProfit)
                        : sum;
                }, 0)
            ),

            incompleteCostItems,
            incompleteCostQuantity,
            incompleteCostRevenue: roundMoney(incompleteCostRevenue),

            completeItems: rows.length - incompleteCostItems,

            note: "Gross profit is calculated only for items with a valid purchase price. Incomplete-cost items are excluded from gross profit."
        };

        res.json({
            success: true,
            summary,
            productBreakdown,
            branchBreakdown,
            dailyBreakdown
        });

    } catch (error) {
        sendError(res, error);
    }
});

module.exports = router;