
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// =====================================
// BANGLADESH PHONE NUMBER VALIDATION
// =====================================

const normalizePhone = (phone) => {
    return String(phone || "").replace(/[\s-]/g, "");
};

const isValidBangladeshPhone = (phone) => {
    return /^01[3-9]\d{8}$/.test(phone);
};

// =====================================
// GET: CUSTOMER LIST AND SEARCH
// =====================================

router.get("/", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    try {
        const search = (req.query.q || "").trim();

        const [customers] = await db.query(
            `SELECT id, name, phone, address
             FROM customers
             WHERE name LIKE ? OR phone LIKE ?
             ORDER BY name
             LIMIT 100`,
            [`%${search}%`, `%${search}%`]
        );

        res.json({
            success: true,
            total: customers.length,
            customers
        });

    } catch (error) {
        console.error("Customer List Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to load customers."
        });
    }
});

// =====================================
// POST: CREATE CUSTOMER
// =====================================

router.post("/", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    try {
        const name = String(req.body.name || "").trim();
        const phone = normalizePhone(req.body.phone);
        const address = String(req.body.address || "").trim();

        // Required field validation
        if (!name || !phone) {
            return res.status(400).json({
                success: false,
                message: "Customer name and phone number are required."
            });
        }

        // Bangladesh mobile number validation
        if (!isValidBangladeshPhone(phone)) {
            return res.status(400).json({
                success: false,
                message: "Invalid Bangladesh mobile number. Enter a valid 11-digit number starting with 013 to 019."
            });
        }

        // Check existing customer by phone
        const [existing] = await db.query(
            `SELECT id, name, phone, address
             FROM customers
             WHERE phone = ?
             LIMIT 1`,
            [phone]
        );

        if (existing.length > 0) {
            return res.json({
                success: true,
                message: "Customer already exists.",
                customer: existing[0]
            });
        }

        // Insert new customer
        const [result] = await db.query(
            `INSERT INTO customers (name, phone, address)
             VALUES (?, ?, ?)`,
            [name, phone, address || null]
        );

        res.status(201).json({
            success: true,
            message: "Customer created successfully.",
            customerId: result.insertId,
            customer: {
                id: result.insertId,
                name,
                phone,
                address
            }
        });

    } catch (error) {
        console.error("Create Customer Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to create customer."
        });
    }
});

module.exports = router;
