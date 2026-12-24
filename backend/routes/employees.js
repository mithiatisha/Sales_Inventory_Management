const express = require("express");
const crypto = require("crypto");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// Password hash তৈরি করার function
async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");

    const hash = await new Promise((resolve, reject) => {
        crypto.scrypt(password, salt, 64, (err, key) => {
            if (err) reject(err);
            else resolve(key.toString("hex"));
        });
    });

    return `${salt}:${hash}`;
}

// Employee-এর password ছাড়া তথ্য নেওয়া
async function getEmployee(code) {
    const [rows] = await db.query(
        `SELECT e.id, e.employee_code, e.name, e.phone,
                e.email, b.name AS branch, e.branch_id, e.status
         FROM employees e
         JOIN branches b ON b.id = e.branch_id
         WHERE e.employee_code = ?
         LIMIT 1`,
        [code]
    );

    return rows[0];
}

// Branch name দিয়ে Branch ID খুঁজে বের করা
async function getBranchId(branchName) {
    const [rows] = await db.query(
        `SELECT id FROM branches
         WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))
         AND status = 'Active'
         LIMIT 1`,
        [branchName]
    );

    return rows.length ? rows[0].id : null;
}

// =====================================
// GET ALL EMPLOYEES
// =====================================

router.get("/", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const [employees] = await db.query(
            `SELECT e.id, e.employee_code, e.name, e.phone,
                    e.email, b.name AS branch, e.branch_id, e.status
             FROM employees e
             JOIN branches b ON b.id = e.branch_id
             ORDER BY e.id DESC`
        );

        res.json({
            success: true,
            employees
        });

    } catch (error) {
        console.error("Get employees error:", error);
        res.status(500).json({
            success: false,
            message: "Could not load employees"
        });
    }
});

// =====================================
// CREATE EMPLOYEE
// =====================================

router.post("/", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const {
            name,
            phone,
            email,
            password
        } = req.body;

        const employeeCode = String(
            req.body.employee_code || req.body.id || ""
        ).trim();

        const branch = String(req.body.branch || "").trim();

        const status = req.body.status === "Deactive"
            ? "Deactive"
            : "Active";

        if (!/^[A-Za-z0-9_-]{2,20}$/.test(employeeCode)) {
            return res.status(400).json({
                success: false,
                message: "Invalid Employee ID"
            });
        }

        if (!name || !phone || !branch || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, phone, branch and password are required"
            });
        }

        if (String(password).length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must have at least 6 characters"
            });
        }

        const branchId = await getBranchId(branch);

        if (!branchId) {
            return res.status(400).json({
                success: false,
                message: "Branch not found or inactive"
            });
        }

        const [existing] = await db.query(
            `SELECT id FROM employees
             WHERE LOWER(employee_code) = LOWER(?)
             LIMIT 1`,
            [employeeCode]
        );

        if (existing.length) {
            return res.status(409).json({
                success: false,
                message: "Employee ID already exists"
            });
        }

        const passwordHash = await hashPassword(String(password));

        await db.query(
            `INSERT INTO employees
             (branch_id, employee_code, name, phone, email, password_hash, status)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                branchId,
                employeeCode,
                name.trim(),
                phone.trim(),
                email ? email.trim() : null,
                passwordHash,
                status
            ]
        );

        const employee = await getEmployee(employeeCode);

        res.status(201).json({
            success: true,
            message: "Employee created successfully",
            employee
        });

    } catch (error) {
        console.error("Create employee error:", error);
        res.status(500).json({
            success: false,
            message: "Could not create employee"
        });
    }
});

// =====================================
// UPDATE EMPLOYEE
// =====================================

router.put("/:code", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT e.*, b.name AS branch_name
             FROM employees e
             JOIN branches b ON b.id = e.branch_id
             WHERE e.employee_code = ?
             LIMIT 1`,
            [req.params.code]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Employee not found"
            });
        }

        const oldEmployee = rows[0];

        const employeeCode = String(
            req.body.employee_code || oldEmployee.employee_code
        ).trim();

        const name = String(req.body.name || "").trim();
        const phone = String(req.body.phone || "").trim();
        const email = req.body.email ? req.body.email.trim() : null;
        const branch = String(
            req.body.branch || oldEmployee.branch_name
        ).trim();

        const status = req.body.status === "Deactive"
            ? "Deactive"
            : "Active";

        if (!/^[A-Za-z0-9_-]{2,20}$/.test(employeeCode)) {
            return res.status(400).json({
                success: false,
                message: "Invalid Employee ID"
            });
        }

        if (!name || !phone) {
            return res.status(400).json({
                success: false,
                message: "Name and phone are required"
            });
        }

        const branchId = await getBranchId(branch);

        if (!branchId) {
            return res.status(400).json({
                success: false,
                message: "Branch not found or inactive"
            });
        }

        const [existing] = await db.query(
            `SELECT id FROM employees
             WHERE LOWER(employee_code) = LOWER(?)
             AND id != ?`,
            [employeeCode, oldEmployee.id]
        );

        if (existing.length) {
            return res.status(409).json({
                success: false,
                message: "Employee ID already exists"
            });
        }

        let passwordHash = oldEmployee.password_hash;

        if (req.body.password) {
            if (String(req.body.password).length < 6) {
                return res.status(400).json({
                    success: false,
                    message: "Password must have at least 6 characters"
                });
            }

            passwordHash = await hashPassword(String(req.body.password));
        }

        await db.query(
            `UPDATE employees
             SET branch_id = ?, employee_code = ?, name = ?,
                 phone = ?, email = ?, password_hash = ?, status = ?
             WHERE id = ?`,
            [
                branchId,
                employeeCode,
                name,
                phone,
                email,
                passwordHash,
                status,
                oldEmployee.id
            ]
        );

        const employee = await getEmployee(employeeCode);

        res.json({
            success: true,
            message: "Employee updated successfully",
            employee
        });

    } catch (error) {
        console.error("Update employee error:", error);
        res.status(500).json({
            success: false,
            message: "Could not update employee"
        });
    }
});

// =====================================
// CHANGE EMPLOYEE STATUS
// =====================================

router.patch("/:code/status", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT id, status FROM employees
             WHERE employee_code = ?
             LIMIT 1`,
            [req.params.code]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Employee not found"
            });
        }

        const newStatus = rows[0].status === "Active"
            ? "Deactive"
            : "Active";

        await db.query(
            "UPDATE employees SET status = ? WHERE id = ?",
            [newStatus, rows[0].id]
        );

        const [updated] = await db.query(
            `SELECT e.id, e.employee_code, e.name, e.phone,
                    e.email, b.name AS branch, e.branch_id, e.status
             FROM employees e
             JOIN branches b ON b.id = e.branch_id
             WHERE e.id = ?`,
            [rows[0].id]
        );

        res.json({
            success: true,
            message: "Employee status updated successfully",
            employee: updated[0]
        });

    } catch (error) {
        console.error("Employee status error:", error);
        res.status(500).json({
            success: false,
            message: "Could not update employee status"
        });
    }
});

module.exports = router;
