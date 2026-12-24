
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// ============================================
// EMPLOYEE PROFILE API
// ============================================

// শুধু logged-in Employee এই route ব্যবহার করতে পারবে।
router.use(verifyToken, allowRoles("Employee"));

// ============================================
// GET LOGGED-IN EMPLOYEE PROFILE
// ============================================

router.get("/my-profile", async (req, res) => {
    try {
        // JWT token থেকে logged-in employee ID নেওয়া।
        // auth.js-এ কোন field ব্যবহার করেছ, সেটার সঙ্গে মিলিয়ে নিও।
        const employeeId =
            req.user.employee_id ||
            req.user.employeeId ||
            req.user.id;

        // Employee ID না পাওয়া গেলে request বন্ধ হবে।
        if (!employeeId) {
            return res.status(401).json({
                success: false,
                message: "Employee ID not found in token."
            });
        }

        // Database থেকে শুধু এই employee-এর information আনা।
        // Password hash ইচ্ছাকৃতভাবে SELECT করা হয়নি।
        const sql = `
            SELECT
                e.id,
                e.employee_code,
                e.name,
                e.email,
                e.phone,
                e.status,
                e.created_at AS joining_date,
                b.name AS branch_name
            FROM employees e
            LEFT JOIN branches b
                ON e.branch_id = b.id
            WHERE e.id = ?
            LIMIT 1
        `;

        const [rows] = await db.query(sql, [employeeId]);

        // Employee পাওয়া না গেলে।
        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Employee profile not found."
            });
        }

        const employee = rows[0];

        // Frontend-এ পাঠানোর জন্য profile information।
        return res.status(200).json({
            success: true,
            message: "Employee profile loaded successfully.",
            employee: {
                employee_code: employee.employee_code,
                name: employee.name,
                email: employee.email,
                phone: employee.phone,
                branch_name: employee.branch_name,
                role: "Employee",
                status: employee.status,
                joining_date: employee.joining_date
            }
        });

    } catch (error) {
        console.error("Employee Profile API Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load employee profile."
        });
    }
});

module.exports = router;
