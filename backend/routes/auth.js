
const express = require("express");
const router = express.Router();
const db = require("../database/db");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

// =====================================
// PASSWORD FUNCTIONS
// =====================================

// Password verification
async function verifyPassword(password, passwordHash) {
    if (!passwordHash) return false;

    const [salt, savedHash] = passwordHash.split(":");

    if (!salt || !savedHash || !/^[0-9a-f]{128}$/i.test(savedHash)) {
        return false;
    }

    const newHash = await new Promise((resolve, reject) => {
        crypto.scrypt(password, salt, 64, (err, key) => {
            if (err) reject(err);
            else resolve(key);
        });
    });

    return crypto.timingSafeEqual(
        Buffer.from(savedHash, "hex"),
        newHash
    );
}

// Password hashing
async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");

    const hashedPassword = await new Promise((resolve, reject) => {
        crypto.scrypt(password, salt, 64, (err, key) => {
            if (err) reject(err);
            else resolve(key.toString("hex"));
        });
    });

    return `${salt}:${hashedPassword}`;
}

// =====================================
// OWNER LOGIN
// =====================================

router.post("/owner-login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        const [owners] = await db.query(
            `SELECT * FROM owner_accounts
             WHERE email = ? AND role = 'Main Owner'
             LIMIT 1`,
            [email.trim()]
        );

        if (!owners.length) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const owner = owners[0];

        if (owner.status !== "Active") {
            return res.status(403).json({
                success: false,
                message: "Your account is not active"
            });
        }

        const valid = await verifyPassword(password, owner.password_hash);

        if (!valid) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const token = jwt.sign(
            { id: owner.id, role: "Owner" },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        res.json({
            success: true,
            message: "Owner login successful",
            token,
            owner: {
                id: owner.id,
                name: owner.name,
                email: owner.email,
                phone: owner.phone,
                role: "Owner"
            }
        });

    } catch (error) {
        console.error("Owner login error:", error);

        res.status(500).json({
            success: false,
            message: "Server error during login"
        });
    }
});

// =====================================
// EMPLOYEE LOGIN
// =====================================

router.post("/employee-login", async (req, res) => {
    try {
        const { name, employee_code, branch, password } = req.body;

        if (!name || !employee_code || !branch || !password) {
            return res.status(400).json({
                success: false,
                message: "All employee login fields are required"
            });
        }

        const [employees] = await db.query(
            `SELECT e.*, b.name AS branch_name
             FROM employees e
             JOIN branches b ON e.branch_id = b.id
             WHERE e.employee_code = ?
             AND LOWER(TRIM(e.name)) = LOWER(TRIM(?))
             AND LOWER(TRIM(b.name)) = LOWER(TRIM(?))
             LIMIT 1`,
            [employee_code.trim(), name.trim(), branch.trim()]
        );

        if (!employees.length) {
            return res.status(401).json({
                success: false,
                message: "Invalid name, employee ID or branch"
            });
        }

        const employee = employees[0];

        if (employee.status !== "Active") {
            return res.status(403).json({
                success: false,
                message: "Your account is not active"
            });
        }

        const valid = await verifyPassword(password, employee.password_hash);

        if (!valid) {
            return res.status(401).json({
                success: false,
                message: "Invalid name, ID, password or branch"
            });
        }

        const token = jwt.sign(
            {
                id: employee.id,
                branch_id: employee.branch_id,
                role: "Employee"
            },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        res.json({
            success: true,
            message: "Employee login successful",
            token,
            employee: {
                id: employee.id,
                branch_id: employee.branch_id,
                employee_code: employee.employee_code,
                name: employee.name,
                phone: employee.phone,
                email: employee.email,
                branch: employee.branch_name,
                role: "Employee"
            }
        });

    } catch (error) {
        console.error("Employee login error:", error);

        res.status(500).json({
            success: false,
            message: "Server error during login"
        });
    }
});

// =====================================
// GET LOGGED-IN USER PROFILE
// =====================================

router.get("/me", async (req, res) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authorization token required"
            });
        }

        const token = authHeader.split(" ")[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        let query;

        if (decoded.role === "Owner") {
            query = `
                SELECT id, name, email, phone
                FROM owner_accounts
                WHERE id = ?
                AND role = 'Main Owner'
                AND status = 'Active'
            `;
        } else if (decoded.role === "Employee") {
            query = `
                SELECT e.id, e.name, e.email, e.phone,
                       e.employee_code, e.branch_id,
                       b.name AS branch
                FROM employees e
                JOIN branches b ON e.branch_id = b.id
                WHERE e.id = ?
                AND e.status = 'Active'
            `;
        } else {
            return res.status(403).json({
                success: false,
                message: "Invalid user role"
            });
        }

        const [users] = await db.query(query, [decoded.id]);

        if (!users.length) {
            return res.status(404).json({
                success: false,
                message: "User not found or inactive"
            });
        }

        res.json({
            success: true,
            user: {
                ...users[0],
                role: decoded.role
            }
        });

    } catch (error) {
        console.error("Profile error:", error);

        res.status(401).json({
            success: false,
            message: "Invalid or expired token"
        });
    }
});

// =====================================
// UPDATE OWNER PROFILE
// =====================================

router.put("/profile", async (req, res) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authorization token required"
            });
        }

        const token = authHeader.split(" ")[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (decoded.role !== "Owner") {
            return res.status(403).json({
                success: false,
                message: "Only Owner can update this profile"
            });
        }

        const { name, email, phone, password } = req.body;

        if (!name || !email) {
            return res.status(400).json({
                success: false,
                message: "Name and email are required"
            });
        }

        const cleanName = name.trim();
        const cleanEmail = email.trim().toLowerCase();
        const cleanPhone = phone ? phone.trim() : null;

        if (!cleanName || !cleanEmail) {
            return res.status(400).json({
                success: false,
                message: "Name and email cannot be empty"
            });
        }

        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailPattern.test(cleanEmail)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address"
            });
        }

        // Check Main Owner account
        const [owners] = await db.query(
            `SELECT id FROM owner_accounts
             WHERE id = ?
             AND role = 'Main Owner'
             AND status = 'Active'`,
            [decoded.id]
        );

        if (!owners.length) {
            return res.status(404).json({
                success: false,
                message: "Owner account not found"
            });
        }

        // Check duplicate email
        const [existingEmail] = await db.query(
            `SELECT id FROM owner_accounts
             WHERE email = ? AND id != ?`,
            [cleanEmail, decoded.id]
        );

        if (existingEmail.length > 0) {
            return res.status(409).json({
                success: false,
                message: "This email is already in use"
            });
        }

        // Update with or without password
        if (password && password.trim()) {
            if (password.length < 6) {
                return res.status(400).json({
                    success: false,
                    message: "Password must be at least 6 characters"
                });
            }

            const passwordHash = await hashPassword(password);

            await db.query(
                `UPDATE owner_accounts
                 SET name = ?, email = ?, phone = ?, password_hash = ?
                 WHERE id = ? AND role = 'Main Owner'`,
                [
                    cleanName,
                    cleanEmail,
                    cleanPhone,
                    passwordHash,
                    decoded.id
                ]
            );

        } else {
            await db.query(
                `UPDATE owner_accounts
                 SET name = ?, email = ?, phone = ?
                 WHERE id = ? AND role = 'Main Owner'`,
                [
                    cleanName,
                    cleanEmail,
                    cleanPhone,
                    decoded.id
                ]
            );
        }

        // Return updated profile
        const [updatedOwner] = await db.query(
            `SELECT id, name, email, phone
             FROM owner_accounts
             WHERE id = ?`,
            [decoded.id]
        );

        res.json({
            success: true,
            message: "Profile updated successfully",
            user: {
                ...updatedOwner[0],
                role: "Owner"
            }
        });

    } catch (error) {
        console.error("Profile update error:", error);

        if (error.name === "JsonWebTokenError" ||
            error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        res.status(500).json({
            success: false,
            message: "Server error while updating profile"
        });
    }
});

module.exports = router;
