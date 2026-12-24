
const express = require("express");
const cors = require("cors");
const path = require("path");

// Database connection
const db = require("./database/db");

// Configuration
const config = require("./config");

// Routes
const authRoutes = require("./routes/auth");
const branchRoutes = require("./routes/branches");
const employeeRoutes = require("./routes/employees");
const productRoutes = require("./routes/products");
const stockRoutes = require("./routes/stock");
const customerRoutes = require("./routes/customers");
const salesRoutes = require("./routes/sales");
const reportsRoutes = require("./routes/reports");
const couponRoutes = require("./routes/coupons");
const approvalRoutes = require("./routes/approvals");
const settingsRoutes = require("./routes/settings");
const paymentRoutes = require("./routes/payments");
const employeeProfileRoutes = require("./routes/employeeProfile");
// Authentication middleware
const { verifyToken, allowRoles } = require("./middleware/auth");

// Express application
const app = express();


// =====================================
// MIDDLEWARE
// =====================================

// Allow frontend to connect with backend
app.use(cors());

// Receive JSON data
app.use(express.json());

// Receive form data
app.use(express.urlencoded({ extended: true }));

// Serve frontend HTML, CSS and JavaScript files
app.use(express.static(path.join(__dirname, "../frontend")));



// =====================================
// HOME ROUTE
// =====================================

app.get("/", (req, res) => {
    res.send("Dhaka Electric & Furniture Backend is Running!");
});


// =====================================
// DATABASE CONNECTION TEST
// =====================================

app.get("/test-db", async (req, res) => {
    try {
        const [result] = await db.query("SELECT 1 AS test");

        res.json({
            success: true,
            message: "MariaDB Connected Successfully!",
            result
        });

    } catch (error) {
        console.error("Database error:", error);

        res.status(500).json({
            success: false,
            message: "Database Connection Failed"
        });
    }
});


// =====================================
// API ROUTES
// =====================================

// Authentication
app.use("/api/auth", authRoutes);

// Branch management
app.use("/api/branches", branchRoutes);

// Employee management
app.use("/api/employees", employeeRoutes);

// Product management
app.use("/api/products", productRoutes);

// Stock management
app.use("/api/stock", stockRoutes);

// Customer management
app.use("/api/customers", customerRoutes);

app.use("/api/sales", salesRoutes);

// Reports
app.use("/api/reports", reportsRoutes);

// Coupons
app.use("/api/coupons", couponRoutes);

// Approvals
app.use("/api/approvals", approvalRoutes);
//Settings
app.use("/api/settings", settingsRoutes);

app.use("/api/payments", paymentRoutes);

app.use("/api/employee-profile", employeeProfileRoutes);

app.get(
    "/api/owner-test",
    verifyToken,
    allowRoles("Owner"),
    (req, res) => {
        res.json({
            success: true,
            message: "Welcome Owner! Authentication Successful.",
            user: req.user
        });
    }
);


// =====================================
// START SERVER
// =====================================

app.listen(config.port, () => {
    console.log(`Server running at http://localhost:${config.port}`);
});
