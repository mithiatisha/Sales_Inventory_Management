
const express = require("express");
const router = express.Router();

const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

// =====================================
// 1. GET ALL BRANCHES
// =====================================

router.get("/", verifyToken, async (req, res) => {
    try {
        let sql = `
            SELECT
                b.*,
                (
                    SELECT COUNT(*)
                    FROM employees e
                    WHERE e.branch_id = b.id
                ) AS employeeCount
            FROM branches b
        `;

        let params = [];

        // Employee can see only own branch
        if (req.user.role === "Employee") {
            sql += " WHERE b.id = ?";
            params.push(req.user.branch_id);
        }

        sql += " ORDER BY b.id";

        const [branches] = await db.query(sql, params);

        res.json({
            success: true,
            branches
        });

    } catch (error) {
        console.error("Get branches error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to load branches"
        });
    }
});


// =====================================
// 2. ADD NEW BRANCH
// Owner only
// =====================================

router.post("/", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const {
            name,
            code,
            address,
            phone,
            status = "Active"
        } = req.body;

        if (!name || !code) {
            return res.status(400).json({
                success: false,
                message: "Branch name and code are required"
            });
        }

        if (!["Active", "Deactive"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Status must be Active or Deactive"
            });
        }

        const branchName = name.trim();
        const branchCode = code.trim().toUpperCase();

        if (!branchName || !branchCode) {
            return res.status(400).json({
                success: false,
                message: "Branch name and code are required"
            });
        }

        // Check duplicate name or code
        const [existing] = await db.query(
            `SELECT id FROM branches
             WHERE name = ? OR code = ?`,
            [branchName, branchCode]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Branch name or code already exists"
            });
        }

        // Insert branch
        const [result] = await db.query(
            `INSERT INTO branches
            (name, code, address, phone, status)
            VALUES (?, ?, ?, ?, ?)`,
            [
                branchName,
                branchCode,
                address?.trim() || null,
                phone?.trim() || null,
                status
            ]
        );

        res.status(201).json({
            success: true,
            message: "Branch created successfully",
            branch: {
                id: result.insertId,
                name: branchName,
                code: branchCode,
                address: address?.trim() || null,
                phone: phone?.trim() || null,
                status
            }
        });

    } catch (error) {
        console.error("Add branch error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to create branch"
        });
    }
});


// =====================================
// 3. UPDATE BRANCH
// Owner only
// =====================================

router.put("/:id", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const branchId = req.params.id;
        const { name, code, address, phone, status } = req.body;

        // Check branch exists
        const [branches] = await db.query(
            "SELECT * FROM branches WHERE id = ?",
            [branchId]
        );

        if (branches.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Branch not found"
            });
        }

        const oldBranch = branches[0];

        const branchName = name !== undefined
            ? name.trim()
            : oldBranch.name;

        const branchCode = code !== undefined
            ? code.trim().toUpperCase()
            : oldBranch.code;

        const branchAddress = address !== undefined
            ? address.trim() || null
            : oldBranch.address;

        const branchPhone = phone !== undefined
            ? phone.trim() || null
            : oldBranch.phone;

        const branchStatus = status !== undefined
            ? status
            : oldBranch.status;

        if (!branchName || !branchCode) {
            return res.status(400).json({
                success: false,
                message: "Branch name and code are required"
            });
        }

        if (!["Active", "Deactive"].includes(branchStatus)) {
            return res.status(400).json({
                success: false,
                message: "Status must be Active or Deactive"
            });
        }

        // Check duplicate name or code
        const [existing] = await db.query(
            `SELECT id FROM branches
             WHERE (name = ? OR code = ?)
             AND id <> ?`,
            [branchName, branchCode, branchId]
        );

        if (existing.length > 0) {
            return res.status(409).json({
                success: false,
                message: "Another branch already uses this name or code"
            });
        }

        // Update branch
        await db.query(
            `UPDATE branches
             SET name = ?,
                 code = ?,
                 address = ?,
                 phone = ?,
                 status = ?
             WHERE id = ?`,
            [
                branchName,
                branchCode,
                branchAddress,
                branchPhone,
                branchStatus,
                branchId
            ]
        );

        res.json({
            success: true,
            message: "Branch updated successfully"
        });

    } catch (error) {
        console.error("Update branch error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update branch"
        });
    }
});


// =====================================
// 4. CHANGE BRANCH STATUS
// Owner only
// =====================================

router.patch("/:id/status", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const branchId = req.params.id;
        const { status } = req.body;

        if (!["Active", "Deactive"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Status must be Active or Deactive"
            });
        }

        // Check branch exists
        const [branches] = await db.query(
            "SELECT id FROM branches WHERE id = ?",
            [branchId]
        );

        if (branches.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Branch not found"
            });
        }

        await db.query(
            "UPDATE branches SET status = ? WHERE id = ?",
            [status, branchId]
        );

        res.json({
            success: true,
            message: "Branch status updated successfully",
            status
        });

    } catch (error) {
        console.error("Branch status error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update branch status"
        });
    }
});

module.exports = router;
