
const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

const defaultSettings = {
    maxDiscount: 10,
    allowCoupons: "yes",
    emiInterest: 0,
    emiTenures: "3, 6, 9, 12",
    strictEmiRules: false
};

// =====================================
// GET SETTINGS
// =====================================

router.get("/", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT `key`, `value` FROM settings"
        );

        const settings = { ...defaultSettings };

        rows.forEach(row => {
            let value = row.value;

            if (row.key === "maxDiscount" || row.key === "emiInterest") {
                value = Number(value);
            }

            if (row.key === "strictEmiRules") {
                value = value === "true";
            }

            settings[row.key] = value;
        });

        res.json({
            success: true,
            settings
        });

    } catch (error) {
        console.error("Get Settings Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to load settings."
        });
    }
});

// =====================================
// UPDATE SETTINGS
// =====================================

router.put("/", verifyToken, allowRoles("Owner"), async (req, res) => {
    try {
        const {
            maxDiscount,
            allowCoupons,
            emiInterest,
            emiTenures,
            strictEmiRules
        } = req.body;

        const discount = Number(maxDiscount);
        const interest = Number(emiInterest);

        if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
            return res.status(400).json({
                success: false,
                message: "Maximum discount must be between 0 and 100."
            });
        }

        if (!Number.isFinite(interest) || interest < 0 || interest > 100) {
            return res.status(400).json({
                success: false,
                message: "EMI interest must be between 0 and 100."
            });
        }

        if (!["yes", "no"].includes(String(allowCoupons))) {
            return res.status(400).json({
                success: false,
                message: "Invalid coupon setting."
            });
        }

        const allowedTenures = [3, 6, 9, 12];

        const tenureList = String(emiTenures || "")
            .split(",")
            .map(item => Number(item.trim()));

        if (
            tenureList.length === 0 ||
            tenureList.some(item =>
                !Number.isInteger(item) || !allowedTenures.includes(item)
            ) ||
            new Set(tenureList).size !== tenureList.length
        ) {
            return res.status(400).json({
                success: false,
                message: "EMI tenures must be unique values from 3, 6, 9, 12."
            });
        }

        const settings = {
            maxDiscount: String(discount),
            allowCoupons: String(allowCoupons),
            emiInterest: String(interest),
            emiTenures: tenureList.join(", "),
            strictEmiRules: String(strictEmiRules === true)
        };

        const connection = await db.getConnection();

        try {
            await connection.beginTransaction();

            for (const [key, value] of Object.entries(settings)) {
                await connection.query(
                    `INSERT INTO settings (\`key\`, \`value\`)
                     VALUES (?, ?)
                     ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`)`,
                    [key, value]
                );
            }

            await connection.commit();

        } catch (error) {
            await connection.rollback();
            throw error;

        } finally {
            connection.release();
        }

        res.json({
            success: true,
            message: "Settings updated successfully."
        });

    } catch (error) {
        console.error("Update Settings Error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to update settings."
        });
    }
});

module.exports = router;
