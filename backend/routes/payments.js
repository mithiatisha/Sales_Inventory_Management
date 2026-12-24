
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

router.use(verifyToken, allowRoles("Owner", "Employee"));

// =====================================
// GET ALL PAYMENTS
// =====================================

router.get("/", async (req, res) => {
    try {
        let sql = `
            SELECT
                p.id,
                p.sale_id,
                p.amount,
                p.payment_method,
                p.payment_date,
                p.received_by_name,
                p.received_by_role,
                p.notes,
                b.name AS branch,
                c.name AS customer_name,
                c.phone AS customer_phone
            FROM payments p
            JOIN sales s ON s.id = p.sale_id
            LEFT JOIN branches b ON b.id = s.branch_id
            LEFT JOIN customers c ON c.id = s.customer_id
        `;

        const conditions = [];
        const params = [];

        if (req.user.role === "Employee") {
            conditions.push("s.branch_id = ?");
            params.push(req.user.branch_id);
        } else if (req.query.branch_id) {
            conditions.push("s.branch_id = ?");
            params.push(Number(req.query.branch_id));
        }

        if (conditions.length > 0) {
            sql += " WHERE " + conditions.join(" AND ");
        }

        sql += " ORDER BY p.payment_date DESC, p.id DESC LIMIT 1000";

        const [payments] = await db.query(sql, params);

        res.json({
            success: true,
            count: payments.length,
            payments
        });

    } catch (error) {
        console.error("Get Payments Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to load payments."
        });
    }
});


// =====================================
// RECORD EMI PAYMENT
// =====================================

router.post("/", async (req, res) => {
    let connection;

    try {
        const saleId = Number(req.body.sale_id);
        const amount = Number(req.body.amount);

        const method = ["Cash", "Bank", "Mobile Banking"].includes(
            req.body.payment_method
        ) ? req.body.payment_method : "Cash";

        const notes = String(req.body.notes || "").trim();

        if (!Number.isInteger(saleId) || saleId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid sale ID."
            });
        }

        if (!Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid payment amount."
            });
        }

        connection = await db.getConnection();

        await connection.beginTransaction();

        // Lock sale row to prevent simultaneous overpayment
        const [sales] = await connection.query(
            `SELECT id, branch_id, payment_type, paid_amount, due_amount
             FROM sales
             WHERE id = ?
             FOR UPDATE`,
            [saleId]
        );

        if (sales.length === 0) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Sale not found."
            });
        }

        const sale = sales[0];

        // Employee can access only own branch
        if (
            req.user.role === "Employee" &&
            Number(sale.branch_id) !== Number(req.user.branch_id)
        ) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Sale not found."
            });
        }

        if (sale.payment_type !== "EMI") {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: "Payment collection is only available for EMI sales."
            });
        }

        const paidAmount = Number(sale.paid_amount);
        const dueAmount = Number(sale.due_amount);

        if (dueAmount <= 0) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: "This sale has no balance due."
            });
        }

        if (amount > dueAmount) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: `Amount cannot exceed the balance due (${dueAmount}).`
            });
        }

        // Get receiver name from database
        let receiverName = "";

        if (req.user.role === "Owner") {
            const [owners] = await connection.query(
                "SELECT name FROM owner_accounts WHERE id = ? AND role = 'Main Owner'",
                [req.user.id]
            );

            receiverName = owners[0]?.name || "Owner";

        } else {
            const [employees] = await connection.query(
                "SELECT name FROM employees WHERE id = ?",
                [req.user.id]
            );

            receiverName = employees[0]?.name || "Employee";
        }

        const newPaidAmount = Number((paidAmount + amount).toFixed(2));
        const newDueAmount = Number((dueAmount - amount).toFixed(2));

        // Insert payment record
        const [paymentResult] = await connection.query(
            `INSERT INTO payments
                (sale_id, amount, payment_method, payment_date,
                 received_by_name, received_by_role, notes)
             VALUES (?, ?, ?, NOW(), ?, ?, ?)`,
            [
                saleId,
                amount,
                method,
                receiverName,
                req.user.role,
                notes
            ]
        );

        // Update sale balance
        await connection.query(
            `UPDATE sales
             SET paid_amount = ?, due_amount = ?
             WHERE id = ?`,
            [newPaidAmount, newDueAmount, saleId]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: "Payment recorded successfully.",
            payment: {
                id: paymentResult.insertId,
                sale_id: saleId,
                amount,
                payment_method: method,
                received_by_name: receiverName,
                received_by_role: req.user.role,
                paid_amount: newPaidAmount,
                due_amount: newDueAmount
            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        console.error("Record Payment Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to record payment."
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});

module.exports = router;
