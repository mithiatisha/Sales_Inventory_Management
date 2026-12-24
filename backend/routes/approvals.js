
const express = require("express");
const router = express.Router();

const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");


// ==========================================
// COMMON QUERY
// ==========================================

// sale_data is intentionally excluded.
// It contains the complete saved sale draft and should not
// be exposed through the approval list API.
const approvalQuery = `
    SELECT
        a.id,
        a.employee_id,
        a.branch_id,
        a.request_type,
        a.reference_id,
        a.requested_amount,
        a.reason,
        a.status,
        a.requested_at,
        a.reviewed_by_owner_id,
        a.reviewed_at,
        e.name AS employee_name,
        b.name AS branch_name
    FROM approval_requests a
    JOIN employees e ON e.id = a.employee_id
    JOIN branches b ON b.id = a.branch_id
`;


// ==========================================
// 1. GET APPROVAL REQUESTS
// Owner: All requests
// Employee: Own requests only
// ==========================================

router.get(
    "/",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        try {

            let sql = approvalQuery;
            const conditions = [];
            const params = [];

            // Employees can only see their own requests.
            if (req.user.role === "Employee") {
                conditions.push("a.employee_id = ?");
                params.push(req.user.id);
            }

            // Optional status filter.
            if (
                ["Pending", "Approved", "Rejected"].includes(
                    req.query.status
                )
            ) {
                conditions.push("a.status = ?");
                params.push(req.query.status);
            }

            if (conditions.length > 0) {
                sql += " WHERE " + conditions.join(" AND ");
            }

            sql += " ORDER BY a.requested_at DESC";

            const [requests] = await db.query(sql, params);

            return res.json({
                success: true,
                requests
            });

        } catch (error) {

            console.error("Get approvals error:", error);

            return res.status(500).json({
                success: false,
                message: "Failed to load approval requests."
            });
        }
    }
);


// ==========================================
// 2. GET PENDING APPROVAL COUNT
// Owner only
// ==========================================

router.get(
    "/pending-count",
    verifyToken,
    allowRoles("Owner"),
    async (req, res) => {

        try {

            const [rows] = await db.query(
                `SELECT COUNT(*) AS total
                 FROM approval_requests
                 WHERE status = 'Pending'`
            );

            return res.json({
                success: true,
                count: Number(rows[0].total)
            });

        } catch (error) {

            console.error("Pending count error:", error);

            return res.status(500).json({
                success: false,
                message: "Failed to load pending count."
            });
        }
    }
);


// ==========================================
// 3. EMPLOYEE SEND APPROVAL REQUEST
// Employee only
// ==========================================

// Note:
// New Sale discount requests are created directly inside
// sales.js because they must also save sale_data.
// This endpoint remains available for Return and Exchange
// requests and other regular approval requests.

router.post(
    "/",
    verifyToken,
    allowRoles("Employee"),
    async (req, res) => {

        try {

            const employeeId = req.user.id;
            const branchId = req.user.branch_id;

            const {
                request_type,
                reference_id,
                requested_amount,
                reason
            } = req.body;

            const allowedTypes = [
                "Return",
                "Exchange"
            ];

            // Discount requests must use the New Sale API.
            if (!allowedTypes.includes(request_type)) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Discount requests must be submitted through New Sale."
                });
            }

            // Validate reason.
            if (
                typeof reason !== "string" ||
                !reason.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide a reason."
                });
            }

            // Validate requested amount.
            const amount =
                requested_amount === undefined ||
                requested_amount === null ||
                requested_amount === ""
                    ? 0
                    : Number(requested_amount);

            if (
                !Number.isFinite(amount) ||
                amount < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid requested amount."
                });
            }

            // Validate reference ID if provided.
            let referenceId = null;

            if (
                reference_id !== undefined &&
                reference_id !== null &&
                reference_id !== ""
            ) {

                referenceId = Number(reference_id);

                if (
                    !Number.isInteger(referenceId) ||
                    referenceId <= 0
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid reference ID."
                    });
                }
            }

            // Insert the approval request.
            const [result] = await db.query(
                `INSERT INTO approval_requests
                (
                    employee_id,
                    branch_id,
                    request_type,
                    reference_id,
                    requested_amount,
                    reason,
                    status
                )
                VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
                [
                    employeeId,
                    branchId,
                    request_type,
                    referenceId,
                    amount,
                    reason.trim()
                ]
            );

            // Fetch the new request without exposing sale_data.
            const [requests] = await db.query(
                approvalQuery + " WHERE a.id = ?",
                [result.insertId]
            );

            return res.status(201).json({
                success: true,
                message: "Approval request submitted successfully.",
                request: requests[0]
            });

        } catch (error) {

            console.error("Create approval error:", error);

            return res.status(500).json({
                success: false,
                message: "Failed to submit approval request."
            });
        }
    }
);


// ==========================================
// 4. OWNER APPROVE / REJECT REQUEST
// Owner only
// ==========================================

router.patch(
    "/:id/decision",
    verifyToken,
    allowRoles("Owner"),
    async (req, res) => {

        let connection;

        try {

            const requestId = Number(req.params.id);
            const { decision } = req.body;
            const ownerId = req.user.id;

            if (
                !Number.isInteger(requestId) ||
                requestId <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid request ID."
                });
            }

            if (
                !["Approved", "Rejected"].includes(decision)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Decision must be Approved or Rejected."
                });
            }

            connection = await db.getConnection();
            await connection.beginTransaction();

            // Lock the request to prevent two simultaneous decisions.
            const [existing] = await connection.query(
                `SELECT id, status, request_type, reference_id
                 FROM approval_requests
                 WHERE id = ?
                 FOR UPDATE`,
                [requestId]
            );

            if (existing.length === 0) {
                throw new Error("Approval request not found.");
            }

            const request = existing[0];

            if (request.status !== "Pending") {
                throw new Error(
                    "This request has already been reviewed."
                );
            }

            // Save Owner's decision.
            const [result] = await connection.query(
                `UPDATE approval_requests
                 SET
                    status = ?,
                    reviewed_by_owner_id = ?,
                    reviewed_at = NOW()
                 WHERE id = ?
                   AND status = 'Pending'`,
                [
                    decision,
                    ownerId,
                    requestId
                ]
            );

            if (result.affectedRows !== 1) {
                throw new Error(
                    "This request has already been reviewed."
                );
            }

            // IMPORTANT:
            // Approving a Discount request does NOT create a sale.
            // The Employee must complete it using:
            // POST /api/sales with approval_request_id.
            //
            // Rejecting a request also does not create a sale.

            // Fetch the updated request.
            const [requests] = await connection.query(
                approvalQuery + " WHERE a.id = ?",
                [requestId]
            );

            await connection.commit();

            return res.json({
                success: true,
                message: `Request ${decision.toLowerCase()} successfully.`,
                request: requests[0]
            });

        } catch (error) {

            if (connection) {
                await connection.rollback();
            }

            console.error("Approval decision error:", error);

            const statusCode =
                error.message === "Approval request not found."
                    ? 404
                    : error.message.includes("already been reviewed")
                        ? 409
                        : 400;

            return res.status(statusCode).json({
                success: false,
                message: error.message ||
                    "Failed to update approval request."
            });

        } finally {

            if (connection) {
                connection.release();
            }
        }
    }
);


module.exports = router;
