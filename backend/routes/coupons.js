
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// Get coupons
router.get("/", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    try {
        const isOwner = req.user.role === "Owner";

        const [coupons] = await db.query(
            `SELECT * FROM coupons
             ${isOwner ? "" : "WHERE status = 'Active' AND start_date <= CURDATE() AND end_date >= CURDATE()"}
             ORDER BY id DESC`
        );

        res.json({ success: true, coupons });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Get single coupon
router.get("/:id", verifyToken, allowRoles("Owner", "Employee"), async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT * FROM coupons WHERE id = ?",
            [req.params.id]
        );

        if (!rows.length)
            return res.status(404).json({ success: false, message: "Coupon not found." });

        res.json({ success: true, coupon: rows[0] });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Create coupon (Owner only)
router.post("/", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        let { code, discount_type, discount_value, start_date, end_date, status } = req.body;

        code = code?.trim().toUpperCase();

        if (!code || !discount_type || !discount_value || !start_date || !end_date)
            return res.status(400).json({ success: false, message: "All required fields must be provided." });

        if (!["Percentage", "Fixed"].includes(discount_type))
            return res.status(400).json({ success: false, message: "Invalid discount type." });

        if (Number(discount_value) <= 0 ||
            (discount_type === "Percentage" && Number(discount_value) > 100))
            return res.status(400).json({ success: false, message: "Invalid discount value." });

        if (new Date(start_date) > new Date(end_date))
            return res.status(400).json({ success: false, message: "End date must be after start date." });

        const [existing] = await db.query(
            "SELECT id FROM coupons WHERE code = ?",
            [code]
        );

        if (existing.length)
            return res.status(409).json({ success: false, message: "Coupon code already exists." });

        const [result] = await db.query(
            `INSERT INTO coupons
             (code, discount_type, discount_value, start_date, end_date, status)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [code, discount_type, discount_value, start_date, end_date, status || "Active"]
        );

        res.status(201).json({
            success: true,
            message: "Coupon created successfully.",
            couponId: result.insertId
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Update coupon (Owner only)
router.put("/:id", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const { code, discount_type, discount_value, start_date, end_date, status } = req.body;

        if (!code || !discount_type || !discount_value || !start_date || !end_date)
            return res.status(400).json({ success: false, message: "All required fields must be provided." });

        if (!["Percentage", "Fixed"].includes(discount_type))
            return res.status(400).json({ success: false, message: "Invalid discount type." });

        if (Number(discount_value) <= 0 ||
            (discount_type === "Percentage" && Number(discount_value) > 100))
            return res.status(400).json({ success: false, message: "Invalid discount value." });

        if (new Date(start_date) > new Date(end_date))
            return res.status(400).json({ success: false, message: "End date must be after start date." });

        const [result] = await db.query(
            `UPDATE coupons SET
             code = ?, discount_type = ?, discount_value = ?,
             start_date = ?, end_date = ?, status = ?
             WHERE id = ?`,
            [code.trim().toUpperCase(), discount_type, discount_value,
             start_date, end_date, status || "Active", req.params.id]
        );

        if (!result.affectedRows)
            return res.status(404).json({ success: false, message: "Coupon not found." });

        res.json({ success: true, message: "Coupon updated successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Change coupon status (Owner only)
router.patch("/:id/status", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const { status } = req.body;

        if (!["Active", "Inactive"].includes(status))
            return res.status(400).json({ success: false, message: "Invalid status." });

        const [result] = await db.query(
            "UPDATE coupons SET status = ? WHERE id = ?",
            [status, req.params.id]
        );

        if (!result.affectedRows)
            return res.status(404).json({ success: false, message: "Coupon not found." });

        res.json({ success: true, message: "Coupon status updated successfully." });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
