const express = require("express");
const db = require("../database/db");
const { verifyToken, allowRoles } = require("../middleware/auth");

const router = express.Router();

// ======================================
// COMMON HELPERS
// ======================================

// Query execute করে শুধু rows return করে।
const getRows = async (sql, params = [], connection = db) => {
    const [rows] = await connection.query(sql, params);
    return rows;
};

// টাকা দুই decimal place-এ রাখে।
const roundMoney = (amount) => {
    return Number(Number(amount || 0).toFixed(2));
};

// টাকা cents-এ convert করে।
const toCents = (amount) => {
    return Math.round(Number(amount || 0) * 100);
};

// Amount সর্বোচ্চ দুই decimal place কি না যাচাই করে।
const hasValidMoneyPrecision = (amount) => {
    return Math.abs(Number(amount) * 100 -
        Math.round(Number(amount) * 100)) < 0.000001;
};

// Employees JWT-এর assigned branch ব্যবহার করবে।
// Owner request থেকে branch নির্বাচন করতে পারবে।
const getBranchId = (req) => {
    if (req.user.role === "Employee") {
        return Number(req.user.branch_id);
    }

    return Number(req.body.branch_id || req.query.branch_id);
};

// Bangladesh mobile number normalize ও validate করে।
const normalizeBangladeshPhone = (value) => {
    let phone = String(value || "").replace(/\D/g, "");

    if (phone.startsWith("880")) {
        phone = "0" + phone.slice(3);
    }

    return /^01[3-9]\d{8}$/.test(phone) ? phone : null;
};

// Database-এর settings table থেকে sales settings আনে।
const getSalesSettings = async (connection) => {

    const defaults = {
        maxDiscount: 10,
        allowCoupons: "yes",
        emiInterest: 0,
        emiTenures: "3, 6, 9, 12"
    };

    const rows = await getRows(
        "SELECT `key`, `value` FROM settings",
        [],
        connection
    );

    const settings = { ...defaults };

    for (const row of rows) {
        if (Object.prototype.hasOwnProperty.call(settings, row.key)) {
            settings[row.key] = row.value;
        }
    }

    settings.maxDiscount = Number(settings.maxDiscount);
    settings.emiInterest = Number(settings.emiInterest);

    if (
        !Number.isFinite(settings.maxDiscount) ||
        settings.maxDiscount < 0 ||
        settings.maxDiscount > 100
    ) {
        settings.maxDiscount = defaults.maxDiscount;
    }

    if (
        !Number.isFinite(settings.emiInterest) ||
        settings.emiInterest < 0 ||
        settings.emiInterest > 100
    ) {
        settings.emiInterest = defaults.emiInterest;
    }

    settings.allowedTenures = String(settings.emiTenures)
        .split(",")
        .map(value => Number(value.trim()))
        .filter(value => [3, 6, 9, 12].includes(value));

    if (settings.allowedTenures.length === 0) {
        settings.allowedTenures = [3, 6, 9, 12];
    }

    return settings;
};

// EMI installment-এর due date তৈরি করে।
const getInstallmentDate = (monthsAfter) => {

    const today = new Date();
    const originalDay = today.getDate();

    const date = new Date(
        today.getFullYear(),
        today.getMonth() + monthsAfter + 1,
        1
    );

    const lastDay = new Date(
        date.getFullYear(),
        date.getMonth() + 1,
        0
    ).getDate();

    date.setDate(Math.min(originalDay, lastDay));

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
};


// ======================================
// EMI OVERDUE REDISTRIBUTION
// ======================================

// সব overdue installment-এর বকেয়া একবার হিসাব করে
// পরবর্তী unpaid installment-গুলোর মধ্যে ভাগ করে দেয়।
const rollForwardOverdueInstallments = async (connection, saleId) => {

    // প্রথমে যেসব installment-এর due date পার হয়েছে
    // সেগুলোকে Overdue হিসেবে চিহ্নিত করা হয়।
    await connection.query(
        `UPDATE emi_installments
         SET status = 'Overdue'
         WHERE sale_id = ?
           AND due_date < CURDATE()
           AND status IN ('Pending', 'Partial')`,
        [saleId]
    );

    // সব overdue installment একসঙ্গে lock করে আনা হয়।
    const [overdueRows] = await connection.query(
        `SELECT *
         FROM emi_installments
         WHERE sale_id = ?
           AND due_date < CURDATE()
           AND status = 'Overdue'
         ORDER BY installment_number ASC
         FOR UPDATE`,
        [saleId]
    );

    if (overdueRows.length === 0) {
        return;
    }

    // সব overdue installment-এর বকেয়া যোগ করা।
    // প্রতিটি installment আলাদাভাবে redistribute করা হবে না।
    let totalOverdueCents = 0;

    let lastOverdueNumber = 0;

    for (const installment of overdueRows) {

        const amountCents = toCents(installment.amount);
        const paidCents = toCents(installment.paid_amount);

        const unpaidCents = Math.max(
            0,
            amountCents - paidCents
        );

        totalOverdueCents += unpaidCents;

        lastOverdueNumber = Math.max(
            lastOverdueNumber,
            Number(installment.installment_number)
        );
    }

    // আগের overdue installment-গুলো আর active থাকবে না।
    // এগুলোর বকেয়া এখন পরবর্তী installment-এ যোগ হবে।
    for (const installment of overdueRows) {

        await connection.query(
            `UPDATE emi_installments
             SET status = 'Carried Forward',
                 extension_count =
                    COALESCE(extension_count, 0) + 1
             WHERE id = ?`,
            [installment.id]
        );
    }

    // সব overdue installment পরিশোধিত হয়ে থাকলে এখানেই শেষ।
    if (totalOverdueCents <= 0) {
        return;
    }

    // শুধু overdue installment-এর পরের unpaid installment নেওয়া হবে।
    // ইতোমধ্যে Carried Forward বা Paid installment নেওয়া হবে না।
    const [nextInstallments] = await connection.query(
        `SELECT *
         FROM emi_installments
         WHERE sale_id = ?
           AND installment_number > ?
           AND status IN ('Pending', 'Partial')
         ORDER BY installment_number ASC
         FOR UPDATE`,
        [saleId, lastOverdueNumber]
    );

    if (nextInstallments.length > 0) {

        // মোট বকেয়া সমানভাবে ভাগ করা।
        const baseCents = Math.floor(
            totalOverdueCents / nextInstallments.length
        );

        const extraCents =
            totalOverdueCents % nextInstallments.length;

        for (let i = 0; i < nextInstallments.length; i++) {

            const installment = nextInstallments[i];

            // ভাগের বাকি cents শেষ installment-এ যোগ হবে।
            const shareCents =
                baseCents +
                (i === nextInstallments.length - 1
                    ? extraCents
                    : 0);

            if (shareCents <= 0) {
                continue;
            }

            const newAmountCents =
                toCents(installment.amount) + shareCents;

            await connection.query(
                `UPDATE emi_installments
                 SET amount = ?,
                     extension_count =
                        COALESCE(extension_count, 0) + 1
                 WHERE id = ?`,
                [
                    newAmountCents / 100,
                    installment.id
                ]
            );
        }

    } else {

        // আর কোনো পরবর্তী installment না থাকলে
        // একটি নতুন installment তৈরি করা হবে।
        const newAmount = totalOverdueCents / 100;

        await connection.query(
            `INSERT INTO emi_installments
            (
                sale_id,
                installment_number,
                original_due_date,
                due_date,
                amount,
                paid_amount,
                extension_count,
                status
            )
            SELECT
                ?,
                COALESCE(MAX(installment_number), 0) + 1,
                DATE_ADD(
                    GREATEST(
                        COALESCE(MAX(due_date), CURDATE()),
                        CURDATE()
                    ),
                    INTERVAL 1 MONTH
                ),
                DATE_ADD(
                    GREATEST(
                        COALESCE(MAX(due_date), CURDATE()),
                        CURDATE()
                    ),
                    INTERVAL 1 MONTH
                ),
                ?,
                0,
                1,
                'Pending'
            FROM emi_installments
            WHERE sale_id = ?`,
            [
                saleId,
                newAmount,
                saleId
            ]
        );
    }
};


// ======================================
// SALES CONFIGURATION
// ======================================

router.get(
    "/config",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        try {

            const settings = await getSalesSettings(db);

            return res.json({
                success: true,
                settings: {
                    maxDiscount: settings.maxDiscount,
                    allowCoupons: settings.allowCoupons,
                    emiInterest: settings.emiInterest,
                    emiTenures: settings.allowedTenures
                }
            });

        } catch (error) {

            console.error("Sales Config Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load sales settings."
            });
        }
    }
);


// ======================================
// CREATE SALE / COMPLETE APPROVED SALE
// ======================================

router.post(
    "/",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        let connection;

        try {

            connection = await db.getConnection();
            await connection.beginTransaction();

            const isEmployee = req.user.role === "Employee";

            let saleData = req.body || {};

            const approvalRequestId = Number(
                req.body?.approval_request_id || 0
            );

            let approvedRequest = null;

            // ----------------------------------
            // APPROVED DISCOUNT REQUEST CHECK
            // ----------------------------------

            if (approvalRequestId > 0) {

                if (!isEmployee) {
                    throw new Error(
                        "Only an employee can complete an approved discount request."
                    );
                }

                const requests = await getRows(
                    `SELECT *
                     FROM approval_requests
                     WHERE id = ?
                       AND employee_id = ?
                       AND branch_id = ?
                       AND request_type = 'Discount'
                     FOR UPDATE`,
                    [
                        approvalRequestId,
                        req.user.id,
                        req.user.branch_id
                    ],
                    connection
                );

                if (requests.length === 0) {
                    throw new Error("Discount approval request not found.");
                }

                approvedRequest = requests[0];

                if (approvedRequest.status !== "Approved") {
                    throw new Error(
                        "This discount request has not been approved."
                    );
                }

                if (approvedRequest.reference_id) {
                    throw new Error(
                        "This approved request has already been completed."
                    );
                }

                if (!approvedRequest.sale_data) {
                    throw new Error("Saved sale information is missing.");
                }

                try {

                    saleData =
                        typeof approvedRequest.sale_data === "string"
                            ? JSON.parse(approvedRequest.sale_data)
                            : approvedRequest.sale_data;

                } catch (error) {
                    throw new Error(
                        "Saved approval sale information is invalid."
                    );
                }
            }

            // ----------------------------------
            // SALE INFORMATION
            // ----------------------------------

            const {
                customer_name,
                customer_phone,
                customer_address,
                payment_type,
                items,
                coupon_code,
                paid_amount,
                payment_method,
                notes,
                extra_discount_percent = 0
            } = saleData;

            // Employee branch JWT থেকে নেওয়া হবে।
            const branchId = isEmployee
                ? Number(req.user.branch_id)
                : Number(saleData.branch_id);

            const paymentType = String(payment_type || "Cash");

            const customerName = String(
                customer_name || ""
            ).trim();

            const customerPhone =
                normalizeBangladeshPhone(customer_phone);

            const extraDiscountPercent =
                Number(extra_discount_percent);

            if (!Number.isInteger(branchId) || branchId <= 0) {
                throw new Error("Valid branch is required.");
            }

            if (!customerName) {
                throw new Error("Customer name is required.");
            }

            if (!customer_phone || !customerPhone) {
                throw new Error(
                    "Enter a valid Bangladesh mobile number (013-019)."
                );
            }

            if (!["Cash", "EMI"].includes(paymentType)) {
                throw new Error("Invalid payment type.");
            }

            if (!Array.isArray(items) || items.length === 0) {
                throw new Error("At least one product is required.");
            }

            if (
                !Number.isFinite(extraDiscountPercent) ||
                extraDiscountPercent < 0 ||
                extraDiscountPercent > 100
            ) {
                throw new Error("Invalid additional discount percentage.");
            }

            // ----------------------------------
            // PAYMENT METHOD VALIDATION
            // ----------------------------------

            if (
                payment_method &&
                String(payment_method) !== "Cash"
            ) {
                throw new Error("Only cash payments are allowed.");
            }

            // ----------------------------------
            // SALES SETTINGS
            // ----------------------------------

            const settings = await getSalesSettings(connection);

            // Employee Owner-configured EMI interest ব্যবহার করবে।
            const interestRate = isEmployee
                ? Number(settings.emiInterest)
                : Number(saleData.emi_interest_rate || 0);

            if (
                !Number.isFinite(interestRate) ||
                interestRate < 0 ||
                interestRate > 100
            ) {
                throw new Error("Invalid EMI interest setting.");
            }

            if (
                paymentType === "Cash" &&
                interestRate > 0 &&
                !isEmployee
            ) {
                throw new Error(
                    "EMI interest is only applicable to EMI sales."
                );
            }

            const months = Number(saleData.emi_months || 0);

            if (
                paymentType === "EMI" &&
                (
                    !Number.isInteger(months) ||
                    !settings.allowedTenures.includes(months)
                )
            ) {
                throw new Error(
                    "This EMI duration is not allowed by Owner settings."
                );
            }

            // ----------------------------------
            // BRANCH VALIDATION
            // ----------------------------------

            const branches = await getRows(
                `SELECT id, name
                 FROM branches
                 WHERE id = ?
                   AND status = 'Active'`,
                [branchId],
                connection
            );

            if (branches.length === 0) {
                throw new Error("Active branch not found.");
            }

            // ----------------------------------
            // EMPLOYEE / OWNER VALIDATION
            // ----------------------------------

            let employeeId = null;
            let ownerId = null;
            let receiverName = "";

            if (isEmployee) {

                employeeId = req.user.id;

                const employees = await getRows(
                    `SELECT id, name, branch_id
                     FROM employees
                     WHERE id = ?
                       AND status = 'Active'`,
                    [employeeId],
                    connection
                );

                if (
                    employees.length === 0 ||
                    Number(employees[0].branch_id) !== branchId
                ) {
                    throw new Error(
                        "Employee or branch information is invalid."
                    );
                }

                receiverName = employees[0].name;

            } else {

                ownerId = req.user.id;

                const owners = await getRows(
                    `SELECT id, name
                     FROM owner_accounts
                     WHERE id = ?
                       AND status = 'Active'`,
                    [ownerId],
                    connection
                );

                if (owners.length === 0) {
                    throw new Error("Active owner account not found.");
                }

                receiverName = owners[0].name;
            }

            // ----------------------------------
            // COMBINE DUPLICATE PRODUCTS
            // ----------------------------------

            const productMap = new Map();

            for (const item of items) {

                const productId = Number(item.product_id);
                const quantity = Number(item.quantity);

                if (
                    !Number.isInteger(productId) ||
                    productId <= 0 ||
                    !Number.isInteger(quantity) ||
                    quantity <= 0
                ) {
                    throw new Error("Invalid product or quantity.");
                }

                const newQuantity =
                    (productMap.get(productId) || 0) + quantity;

                if (!Number.isSafeInteger(newQuantity)) {
                    throw new Error("Product quantity is too large.");
                }

                productMap.set(productId, newQuantity);
            }

            // ----------------------------------
            // PRODUCT / STOCK VALIDATION
            // ----------------------------------

            let subtotal = 0;

            const saleItems = [];

            for (const [productId, quantity] of productMap) {

                const products = await getRows(
                    `SELECT
                        p.id,
                        p.name,
                        p.product_code,
                        p.selling_price,
                        p.purchase_price,
                        bi.quantity AS stock_quantity
                     FROM products p
                     INNER JOIN branch_inventory bi
                        ON bi.product_id = p.id
                     WHERE p.id = ?
                       AND bi.branch_id = ?
                       AND p.status = 'Active'
                     FOR UPDATE`,
                    [
                        productId,
                        branchId
                    ],
                    connection
                );

                if (products.length === 0) {
                    throw new Error(
                        "Product not found or unavailable in this branch."
                    );
                }

                const product = products[0];

                if (Number(product.stock_quantity) < quantity) {
                    throw new Error(
                        `Insufficient stock for ${product.name}. Available: ${product.stock_quantity}`
                    );
                }

                const price = Number(product.selling_price);
                const purchasePrice = Number(product.purchase_price);

                if (
                    !Number.isFinite(price) ||
                    price < 0 ||
                    !Number.isFinite(purchasePrice) ||
                    purchasePrice < 0
                ) {
                    throw new Error(
                        `Invalid product price for ${product.name}.`
                    );
                }

                const lineTotal = roundMoney(price * quantity);

                subtotal += lineTotal;

                saleItems.push({
                    product_id: productId,
                    name: product.name,
                    quantity,
                    price,
                    purchasePrice,
                    lineTotal
                });
            }

            subtotal = roundMoney(subtotal);

            // ----------------------------------
            // COUPON VALIDATION
            // ----------------------------------

            let couponId = null;
            let couponDiscount = 0;

            if (coupon_code) {

                if (
                    isEmployee &&
                    String(settings.allowCoupons).toLowerCase() !== "yes"
                ) {
                    throw new Error(
                        "Coupon usage is currently disabled by Owner."
                    );
                }

                const coupons = await getRows(
                    `SELECT
                        id,
                        discount_type,
                        discount_value
                     FROM coupons
                     WHERE code = ?
                       AND status = 'Active'
                       AND start_date <= CURDATE()
                       AND end_date >= CURDATE()
                     LIMIT 1
                     FOR UPDATE`,
                    [String(coupon_code).trim()],
                    connection
                );

                if (coupons.length === 0) {
                    throw new Error("Invalid or expired coupon.");
                }

                const coupon = coupons[0];

                couponId = coupon.id;

                const couponValue = Number(coupon.discount_value);

                if (
                    !Number.isFinite(couponValue) ||
                    couponValue < 0
                ) {
                    throw new Error("Invalid coupon discount value.");
                }

                if (coupon.discount_type === "Percentage") {

                    if (couponValue > 100) {
                        throw new Error("Invalid coupon percentage.");
                    }

                    couponDiscount =
                        subtotal * couponValue / 100;

                } else if (coupon.discount_type === "Fixed") {

                    couponDiscount = couponValue;

                } else {

                    throw new Error("Invalid coupon discount type.");
                }

                couponDiscount = Math.min(
                    couponDiscount,
                    subtotal
                );
            }

            couponDiscount = roundMoney(couponDiscount);

            // ----------------------------------
            // DISCOUNT CALCULATION
            // ----------------------------------

            const remainingAfterCoupon = roundMoney(
                subtotal - couponDiscount
            );

            const extraDiscountAmount = roundMoney(
                remainingAfterCoupon *
                extraDiscountPercent / 100
            );

            const discountAmount = roundMoney(
                couponDiscount + extraDiscountAmount
            );

            const discountedAmount = roundMoney(
                subtotal - discountAmount
            );

            // ----------------------------------
            // EMI INTEREST CALCULATION
            // ----------------------------------

            const appliedInterestRate =
                paymentType === "EMI" ? interestRate : 0;

            const emiInterestAmount =
                paymentType === "EMI"
                    ? roundMoney(
                        discountedAmount *
                        appliedInterestRate / 100
                    )
                    : 0;

            const totalAmount = roundMoney(
                discountedAmount + emiInterestAmount
            );

            // ----------------------------------
            // EMPLOYEE DISCOUNT APPROVAL
            // ----------------------------------

            if (
                isEmployee &&
                !approvedRequest &&
                extraDiscountPercent > Number(settings.maxDiscount)
            ) {

                const requestedAmount = extraDiscountAmount;

                const saleDraft = {
                    ...saleData,
                    branch_id: branchId,
                    customer_name: customerName,
                    customer_phone: customerPhone,
                    extra_discount_percent: extraDiscountPercent
                };

                const [approvalResult] = await connection.query(
                    `INSERT INTO approval_requests
                    (
                        employee_id,
                        branch_id,
                        request_type,
                        reference_id,
                        requested_amount,
                        reason,
                        sale_data,
                        status,
                        requested_at
                    )
                    VALUES (?, ?, 'Discount', NULL, ?, ?, ?, 'Pending', NOW())`,
                    [
                        employeeId,
                        branchId,
                        requestedAmount,
                        `Requested ${extraDiscountPercent}% discount; allowed limit is ${settings.maxDiscount}%.`,
                        JSON.stringify(saleDraft)
                    ]
                );

                await connection.commit();

                return res.status(201).json({
                    success: true,
                    approval_required: true,
                    approval_request_id: approvalResult.insertId,
                    message:
                        "Discount approval requested. Sale is not completed and stock has not been deducted.",
                    requested_discount_percent: extraDiscountPercent,
                    allowed_discount_percent: settings.maxDiscount,
                    requested_discount_amount: requestedAmount,
                    status: "Pending"
                });
            }

            // ----------------------------------
            // INITIAL PAYMENT CALCULATION
            // ----------------------------------

            let paidAmount;

            if (paymentType === "Cash") {

                // Cash sale সবসময় সম্পূর্ণ paid।
                paidAmount = totalAmount;

            } else {

                paidAmount = Number(paid_amount || 0);

                if (
                    !Number.isFinite(paidAmount) ||
                    paidAmount < 0 ||
                    paidAmount > totalAmount ||
                    !hasValidMoneyPrecision(paidAmount)
                ) {
                    throw new Error(
                        "Invalid initial payment amount."
                    );
                }
            }

            const emiMonths =
                paymentType === "EMI" ? months : null;

            const dueAmount = roundMoney(
                totalAmount - paidAmount
            );

            const monthlyInstallment =
                paymentType === "EMI" && dueAmount > 0
                    ? roundMoney(dueAmount / emiMonths)
                    : 0;

            const saleStatus =
                dueAmount <= 0 ? "Completed" : "Pending";

            // Unique invoice number।
            const invoiceNumber =
                "DEF-" +
                Date.now() +
                "-" +
                Math.floor(Math.random() * 1000);

            // ----------------------------------
            // CUSTOMER CREATE / UPDATE
            // ----------------------------------

            const customers = await getRows(
                `SELECT id
                 FROM customers
                 WHERE phone = ?
                 LIMIT 1
                 FOR UPDATE`,
                [customerPhone],
                connection
            );

            let customerId;

            if (customers.length > 0) {

                customerId = customers[0].id;

                await connection.query(
                    `UPDATE customers
                     SET name = ?,
                         address = ?
                     WHERE id = ?`,
                    [
                        customerName,
                        customer_address || null,
                        customerId
                    ]
                );

            } else {

                const [customerResult] = await connection.query(
                    `INSERT INTO customers
                    (name, phone, address)
                    VALUES (?, ?, ?)`,
                    [
                        customerName,
                        customerPhone,
                        customer_address || null
                    ]
                );

                customerId = customerResult.insertId;
            }

            // ----------------------------------
            // CREATE SALE
            // ----------------------------------

            const [saleResult] = await connection.query(
                `INSERT INTO sales
                (
                    invoice_number,
                    branch_id,
                    customer_id,
                    employee_id,
                    owner_id,
                    coupon_id,
                    subtotal,
                    discount_amount,
                    total_amount,
                    payment_type,
                    emi_months,
                    status,
                    coupon_discount,
                    extra_discount_amount,
                    emi_interest_rate,
                    emi_interest_amount,
                    paid_amount,
                    due_amount,
                    monthly_installment
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    invoiceNumber,
                    branchId,
                    customerId,
                    employeeId,
                    ownerId,
                    couponId,
                    subtotal,
                    discountAmount,
                    totalAmount,
                    paymentType,
                    emiMonths,
                    saleStatus,
                    couponDiscount,
                    extraDiscountAmount,
                    appliedInterestRate,
                    emiInterestAmount,
                    paidAmount,
                    dueAmount,
                    monthlyInstallment
                ]
            );

            const saleId = saleResult.insertId;

            // ----------------------------------
            // SALE ITEMS + STOCK DEDUCTION
            // ----------------------------------

            for (let i = 0; i < saleItems.length; i++) {

                const item = saleItems[i];

                // Discount প্রতিটি product-এর line total অনুযায়ী ভাগ।
                let itemDiscount = subtotal > 0
                    ? roundMoney(
                        discountAmount *
                        item.lineTotal / subtotal
                    )
                    : 0;

                // শেষ item-এ rounding difference adjust করা।
                if (i === saleItems.length - 1) {

                    const previousDiscount = saleItems
                        .slice(0, -1)
                        .reduce((sum, previousItem) => {
                            return sum + (
                                subtotal > 0
                                    ? roundMoney(
                                        discountAmount *
                                        previousItem.lineTotal / subtotal
                                    )
                                    : 0
                            );
                        }, 0);

                    itemDiscount = roundMoney(
                        discountAmount - previousDiscount
                    );
                }

                const finalLineTotal = roundMoney(
                    item.lineTotal - itemDiscount
                );

                await connection.query(
                    `INSERT INTO sale_items
                    (
                        sale_id,
                        product_id,
                        quantity,
                        unit_price,
                        purchase_price,
                        discount_amount,
                        total_price
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        saleId,
                        item.product_id,
                        item.quantity,
                        item.price,
                        item.purchasePrice,
                        itemDiscount,
                        finalLineTotal
                    ]
                );

                // Branch stock কমানো।
                const [stockUpdate] = await connection.query(
                    `UPDATE branch_inventory
                     SET quantity = quantity - ?
                     WHERE branch_id = ?
                       AND product_id = ?
                       AND quantity >= ?`,
                    [
                        item.quantity,
                        branchId,
                        item.product_id,
                        item.quantity
                    ]
                );

                if (stockUpdate.affectedRows !== 1) {
                    throw new Error(
                        `Stock update failed for ${item.name}.`
                    );
                }

                // Stock movement history।
                await connection.query(
                    `INSERT INTO stock_movements
                    (
                        branch_id,
                        product_id,
                        employee_id,
                        movement_type,
                        quantity,
                        reference_id,
                        notes
                    )
                    VALUES (?, ?, ?, 'Sale', ?, ?, ?)`,
                    [
                        branchId,
                        item.product_id,
                        employeeId,
                        item.quantity,
                        saleId,
                        `Sale invoice ${invoiceNumber}`
                    ]
                );
            }

            // ----------------------------------
            // INITIAL PAYMENT RECORD
            // ----------------------------------

            // Cash sale-এর সম্পূর্ণ টাকা এবং EMI down payment
            // payments table-এ record হবে।
            if (paidAmount > 0) {

                await connection.query(
                    `INSERT INTO payments
                    (
                        sale_id,
                        amount,
                        payment_method,
                        payment_date,
                        received_by_employee_id,
                        received_by_owner_id,
                        received_by_name,
                        received_by_role,
                        notes
                    )
                    VALUES (?, ?, 'Cash', NOW(), ?, ?, ?, ?, ?)`,
                    [
                        saleId,
                        paidAmount,
                        employeeId,
                        ownerId,
                        receiverName,
                        req.user.role,
                        notes || "Initial sale payment"
                    ]
                );
            }

            // ----------------------------------
            // GENERATE EMI INSTALLMENTS
            // ----------------------------------

            if (paymentType === "EMI" && dueAmount > 0) {

                const totalCents = toCents(dueAmount);

                const baseCents = Math.floor(
                    totalCents / emiMonths
                );

                let allocatedCents = 0;

                for (let i = 1; i <= emiMonths; i++) {

                    // শেষ installment-এ rounding difference যোগ।
                    const installmentCents =
                        i === emiMonths
                            ? totalCents - allocatedCents
                            : baseCents;

                    allocatedCents += installmentCents;

                    const installmentAmount =
                        installmentCents / 100;

                    const dueDate = getInstallmentDate(i - 1);

                    await connection.query(
                        `INSERT INTO emi_installments
                        (
                            sale_id,
                            installment_number,
                            original_due_date,
                            due_date,
                            amount,
                            paid_amount,
                            extension_count,
                            status
                        )
                        VALUES (?, ?, ?, ?, ?, 0, 0, 'Pending')`,
                        [
                            saleId,
                            i,
                            dueDate,
                            dueDate,
                            installmentAmount
                        ]
                    );
                }
            }

            // ----------------------------------
            // COMPLETE APPROVED REQUEST
            // ----------------------------------

            if (approvedRequest) {

                const [updateResult] = await connection.query(
                    `UPDATE approval_requests
                     SET reference_id = ?
                     WHERE id = ?
                       AND employee_id = ?
                       AND branch_id = ?
                       AND request_type = 'Discount'
                       AND status = 'Approved'
                       AND reference_id IS NULL`,
                    [
                        saleId,
                        approvalRequestId,
                        req.user.id,
                        branchId
                    ]
                );

                if (updateResult.affectedRows !== 1) {
                    throw new Error(
                        "This approval request has already been completed or changed."
                    );
                }
            }

            // সব কাজ সফল হলে transaction commit।
            await connection.commit();

            return res.status(201).json({
                success: true,
                message: approvedRequest
                    ? "Approved sale completed successfully."
                    : "Sale created successfully.",

                sale: {
                    id: saleId,
                    invoice_number: invoiceNumber,
                    branch_id: branchId,
                    customer_id: customerId,
                    customer_phone: customerPhone,
                    employee_id: employeeId,
                    owner_id: ownerId,
                    sold_by_name: receiverName,
                    sold_by_role: req.user.role,
                    subtotal,
                    coupon_discount: couponDiscount,
                    extra_discount_amount: extraDiscountAmount,
                    discount_amount: discountAmount,
                    emi_interest_rate: appliedInterestRate,
                    emi_interest_amount: emiInterestAmount,
                    total_amount: totalAmount,
                    payment_type: paymentType,
                    emi_months: emiMonths,
                    monthly_installment: monthlyInstallment,
                    paid_amount: paidAmount,
                    due_amount: dueAmount,
                    status: saleStatus
                }
            });

        } catch (error) {

            if (connection) {
                await connection.rollback();
            }

            console.error("Create Sale Error:", error);

            const isDatabaseError = Boolean(
                error.code &&
                ![
                    "ER_DUP_ENTRY",
                    "ER_NO_REFERENCED_ROW_2",
                    "ER_BAD_NULL_ERROR"
                ].includes(error.code)
            );

            return res.status(isDatabaseError ? 500 : 400).json({
                success: false,
                message: isDatabaseError
                    ? "Database error. Unable to create sale."
                    : error.message || "Unable to create sale."
            });

        } finally {

            if (connection) {
                connection.release();
            }
        }
    }
);


// ======================================
// GET ALL SALES
// ======================================

router.get(
    "/",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        try {

            let sql = `
                SELECT
                    s.*,
                    b.name AS branch_name,
                    c.name AS customer_name,
                    c.phone AS customer_phone,
                    e.name AS employee_name,
                    o.name AS owner_name,
                    CASE
                        WHEN s.owner_id IS NOT NULL THEN o.name
                        WHEN s.employee_id IS NOT NULL THEN e.name
                        ELSE 'Unknown'
                    END AS sold_by_name,
                    CASE
                        WHEN s.owner_id IS NOT NULL THEN 'Owner'
                        WHEN s.employee_id IS NOT NULL THEN 'Employee'
                        ELSE 'Unknown'
                    END AS sold_by_role
                FROM sales s
                LEFT JOIN branches b ON s.branch_id = b.id
                LEFT JOIN customers c ON s.customer_id = c.id
                LEFT JOIN employees e ON s.employee_id = e.id
                LEFT JOIN owner_accounts o ON s.owner_id = o.id
            `;

            const conditions = [];
            const params = [];

            // Employee শুধু নিজের branch-এর sales দেখতে পারবে।
            if (req.user.role === "Employee") {

                conditions.push("s.branch_id = ?");
                params.push(req.user.branch_id);

            } else if (req.query.branch_id) {

                const branchId = Number(req.query.branch_id);

                if (!Number.isInteger(branchId) || branchId <= 0) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid branch ID."
                    });
                }

                conditions.push("s.branch_id = ?");
                params.push(branchId);
            }

            if (req.query.from) {
                conditions.push("DATE(s.sale_date) >= ?");
                params.push(req.query.from);
            }

            if (req.query.to) {
                conditions.push("DATE(s.sale_date) <= ?");
                params.push(req.query.to);
            }

            if (req.query.payment_type) {

                if (!["Cash", "EMI"].includes(req.query.payment_type)) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid payment type."
                    });
                }

                conditions.push("s.payment_type = ?");
                params.push(req.query.payment_type);
            }

            if (conditions.length > 0) {
                sql += " WHERE " + conditions.join(" AND ");
            }

            sql += " ORDER BY s.id DESC LIMIT 1000";

            const sales = await getRows(sql, params);

            return res.json({
                success: true,
                total: sales.length,
                sales
            });

        } catch (error) {

            console.error("Get Sales Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to fetch sales."
            });
        }
    }
);


// ======================================
// GET SALES WITH DUE
// ======================================

router.get(
    "/dues",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        try {

            let sql = `
                SELECT
                    s.id,
                    s.invoice_number,
                    s.sale_date,
                    s.total_amount,
                    s.payment_type,
                    s.emi_months,
                    c.name AS customer_name,
                    c.phone AS customer_phone,
                    COALESCE(p.paid_amount, 0) AS paid_amount,
                    ROUND(
                        s.total_amount - COALESCE(p.paid_amount, 0),
                        2
                    ) AS due_amount
                FROM sales s
                LEFT JOIN customers c
                    ON s.customer_id = c.id
                LEFT JOIN (
                    SELECT
                        sale_id,
                        SUM(amount) AS paid_amount
                    FROM payments
                    GROUP BY sale_id
                ) p ON p.sale_id = s.id
                WHERE s.status != 'Cancelled'
            `;

            const params = [];

            if (req.user.role === "Employee") {

                sql += " AND s.branch_id = ?";
                params.push(req.user.branch_id);

            } else if (req.query.branch_id) {

                const branchId = Number(req.query.branch_id);

                if (!Number.isInteger(branchId) || branchId <= 0) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid branch ID."
                    });
                }

                sql += " AND s.branch_id = ?";
                params.push(branchId);
            }

            sql += `
                HAVING due_amount > 0
                ORDER BY s.sale_date DESC
            `;

            const dues = await getRows(sql, params);

            return res.json({
                success: true,
                total: dues.length,
                dues
            });

        } catch (error) {

            console.error("Get Dues Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to fetch dues."
            });
        }
    }
);


// ======================================
// GET SINGLE SALE / INVOICE
// ======================================

router.get(
    "/:id",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        try {

            const saleId = Number(req.params.id);

            if (!Number.isInteger(saleId) || saleId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid sale ID."
                });
            }

            const sales = await getRows(
                `SELECT
                    s.*,
                    b.name AS branch_name,
                    c.name AS customer_name,
                    c.phone AS customer_phone,
                    c.address AS customer_address,
                    e.name AS employee_name,
                    o.name AS owner_name,
                    CASE
                        WHEN s.owner_id IS NOT NULL THEN o.name
                        WHEN s.employee_id IS NOT NULL THEN e.name
                        ELSE 'Unknown'
                    END AS sold_by_name,
                    CASE
                        WHEN s.owner_id IS NOT NULL THEN 'Owner'
                        WHEN s.employee_id IS NOT NULL THEN 'Employee'
                        ELSE 'Unknown'
                    END AS sold_by_role
                 FROM sales s
                 LEFT JOIN branches b ON s.branch_id = b.id
                 LEFT JOIN customers c ON s.customer_id = c.id
                 LEFT JOIN employees e ON s.employee_id = e.id
                 LEFT JOIN owner_accounts o ON s.owner_id = o.id
                 WHERE s.id = ?`,
                [saleId]
            );

            if (sales.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Sale not found."
                });
            }

            const sale = sales[0];

            // Employee অন্য branch-এর invoice দেখতে পারবে না।
            if (
                req.user.role === "Employee" &&
                Number(sale.branch_id) !== Number(req.user.branch_id)
            ) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot access this sale."
                });
            }

            const items = await getRows(
                `SELECT
                    si.*,
                    p.name AS product_name,
                    p.product_code
                 FROM sale_items si
                 LEFT JOIN products p
                    ON si.product_id = p.id
                 WHERE si.sale_id = ?`,
                [saleId]
            );

            const payments = await getRows(
                `SELECT
                    id,
                    amount,
                    payment_method,
                    payment_date,
                    received_by_employee_id,
                    received_by_owner_id,
                    received_by_name,
                    received_by_role,
                    notes
                 FROM payments
                 WHERE sale_id = ?
                 ORDER BY payment_date ASC, id ASC`,
                [saleId]
            );

            const installments = await getRows(
                `SELECT *
                 FROM emi_installments
                 WHERE sale_id = ?
                 ORDER BY installment_number ASC`,
                [saleId]
            );

            const paidAmount = roundMoney(
                payments.reduce(
                    (sum, payment) => sum + Number(payment.amount),
                    0
                )
            );

            const dueAmount = roundMoney(
                Number(sale.total_amount) - paidAmount
            );

            return res.json({
                success: true,
                sale,
                items,
                payments,
                installments,
                paid_amount: paidAmount,
                due_amount: dueAmount
            });

        } catch (error) {

            console.error("Get Sale Error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to fetch sale details."
            });
        }
    }
);


// ======================================
// EMI PAYMENT COLLECTION
// CASH ONLY
// ======================================

router.post(
    "/:id/payments",
    verifyToken,
    allowRoles("Owner", "Employee"),
    async (req, res) => {

        let connection;

        try {

            const saleId = Number(req.params.id);
            const amount = Number(req.body?.amount);

            const paymentMethod =
                req.body?.payment_method || "Cash";

            const notes = req.body?.notes || null;

            // ----------------------------------
            // INPUT VALIDATION
            // ----------------------------------

            if (!Number.isInteger(saleId) || saleId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid sale ID."
                });
            }

            if (
                !Number.isFinite(amount) ||
                amount <= 0 ||
                !hasValidMoneyPrecision(amount)
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Payment amount must be greater than zero and contain maximum two decimal places."
                });
            }

            if (paymentMethod !== "Cash") {
                return res.status(400).json({
                    success: false,
                    message: "Only cash payments are allowed."
                });
            }

            // ----------------------------------
            // START TRANSACTION
            // ----------------------------------

            connection = await db.getConnection();

            await connection.beginTransaction();

            // Sale row lock করে simultaneous payment prevent করা।
            const [sales] = await connection.query(
                `SELECT *
                 FROM sales
                 WHERE id = ?
                 FOR UPDATE`,
                [saleId]
            );

            if (sales.length === 0) {
                throw new Error("Sale not found.");
            }

            const sale = sales[0];

            if (sale.status === "Cancelled") {
                throw new Error(
                    "Cannot collect payment for a cancelled sale."
                );
            }

            // এই endpoint EMI collection-এর জন্য।
            if (sale.payment_type !== "EMI") {
                throw new Error(
                    "EMI payment can only be collected for EMI sales."
                );
            }

            // ----------------------------------
            // EMPLOYEE BRANCH VALIDATION
            // ----------------------------------

            if (req.user.role === "Employee") {

                const [employees] = await connection.query(
                    `SELECT id, name, branch_id
                     FROM employees
                     WHERE id = ?
                       AND status = 'Active'`,
                    [req.user.id]
                );

                if (
                    employees.length === 0 ||
                    Number(employees[0].branch_id) !==
                    Number(sale.branch_id)
                ) {
                    throw new Error(
                        "You cannot collect payment for this branch."
                    );
                }
            }

            // ----------------------------------
            // PAYMENT RECEIVER
            // ----------------------------------

            let receiverName = "";
            let employeeId = null;
            let ownerId = null;

            if (req.user.role === "Owner") {

                const [owners] = await connection.query(
                    `SELECT id, name
                     FROM owner_accounts
                     WHERE id = ?
                       AND status = 'Active'`,
                    [req.user.id]
                );

                if (owners.length === 0) {
                    throw new Error("Active owner account not found.");
                }

                ownerId = owners[0].id;
                receiverName = owners[0].name;

            } else {

                const [employees] = await connection.query(
                    `SELECT id, name
                     FROM employees
                     WHERE id = ?
                       AND status = 'Active'`,
                    [req.user.id]
                );

                if (employees.length === 0) {
                    throw new Error("Active employee account not found.");
                }

                employeeId = employees[0].id;
                receiverName = employees[0].name;
            }

            // ----------------------------------
            // ROLL FORWARD OVERDUE INSTALLMENTS
            // ----------------------------------

            await rollForwardOverdueInstallments(
                connection,
                saleId
            );
            // ======================================
// PARTIAL EMI REDISTRIBUTION
// ======================================

// আংশিক পরিশোধিত installment-এর বাকি টাকা
// পরবর্তী unpaid installment-গুলোর মধ্যে ভাগ করে।
const redistributePartialInstallment = async (
    connection,
    saleId,
    installmentId
) => {

    const [partialRows] = await connection.query(
        `SELECT *
         FROM emi_installments
         WHERE id = ?
           AND sale_id = ?
           AND status = 'Partial'
         FOR UPDATE`,
        [installmentId, saleId]
    );

    if (partialRows.length === 0) {
        return;
    }

    const installment = partialRows[0];

    const remainingCents = Math.max(
        0,
        toCents(installment.amount) -
        toCents(installment.paid_amount)
    );

    if (remainingCents <= 0) {
        return;
    }

    const [nextInstallments] = await connection.query(
        `SELECT *
         FROM emi_installments
         WHERE sale_id = ?
           AND installment_number > ?
           AND status IN ('Pending', 'Partial')
         ORDER BY installment_number ASC
         FOR UPDATE`,
        [
            saleId,
            installment.installment_number
        ]
    );

    // পরবর্তী installment না থাকলে Partial হিসেবেই থাকবে।
    // Due date পার হলে overdue helper extension তৈরি করবে।
    if (nextInstallments.length === 0) {
        return;
    }

    // বর্তমান installment-এর বাকি টাকা forward করা হলো।
    await connection.query(
        `UPDATE emi_installments
         SET status = 'Carried Forward',
             extension_count =
                COALESCE(extension_count, 0) + 1
         WHERE id = ?`,
        [installmentId]
    );

    const baseCents = Math.floor(
        remainingCents / nextInstallments.length
    );

    const extraCents =
        remainingCents % nextInstallments.length;

    for (let i = 0; i < nextInstallments.length; i++) {

        const nextInstallment = nextInstallments[i];

        const shareCents =
            baseCents +
            (
                i === nextInstallments.length - 1
                    ? extraCents
                    : 0
            );

        if (shareCents <= 0) {
            continue;
        }

        const updatedAmountCents =
            toCents(nextInstallment.amount) + shareCents;

        await connection.query(
            `UPDATE emi_installments
             SET amount = ?,
                 extension_count =
                    COALESCE(extension_count, 0) + 1
             WHERE id = ?`,
            [
                updatedAmountCents / 100,
                nextInstallment.id
            ]
        );
    }
};

            // ----------------------------------
            // PREVIOUS PAYMENT CALCULATION
            // ----------------------------------

            const [paymentRows] = await connection.query(
                `SELECT
                    COALESCE(SUM(amount), 0) AS total_paid
                 FROM payments
                 WHERE sale_id = ?`,
                [saleId]
            );

            const totalPaid = roundMoney(
                paymentRows[0].total_paid
            );

            const totalAmount = Number(sale.total_amount);

            const dueAmount = roundMoney(
                totalAmount - totalPaid
            );

            if (dueAmount <= 0) {
                throw new Error(
                    "This sale has no remaining due."
                );
            }

            if (amount > dueAmount) {
                throw new Error(
                    `Payment cannot exceed the due amount of ${dueAmount}.`
                );
            }

       // ----------------------------------
// ALLOCATE PAYMENT TO INSTALLMENTS
// ----------------------------------

let remainingPaymentCents = toCents(amount);

// আংশিক পরিশোধিত installment-এর ID রাখা হবে।
let partiallyPaidInstallmentId = null;

const [installments] = await connection.query(
    `SELECT *
     FROM emi_installments
     WHERE sale_id = ?
       AND status IN ('Pending', 'Partial', 'Overdue')
     ORDER BY installment_number ASC
     FOR UPDATE`,
    [saleId]
);

if (installments.length === 0) {
    throw new Error(
        "No unpaid EMI installment found."
    );
}

// প্রথমে সবচেয়ে পুরোনো unpaid installment-এ payment যাবে।
for (const installment of installments) {

    if (remainingPaymentCents <= 0) {
        break;
    }

    const installmentCents =
        toCents(installment.amount);

    const alreadyPaidCents =
        toCents(installment.paid_amount);

    const installmentDueCents = Math.max(
        0,
        installmentCents - alreadyPaidCents
    );

    if (installmentDueCents <= 0) {
        continue;
    }

    const paymentCents = Math.min(
        remainingPaymentCents,
        installmentDueCents
    );

    const newPaidCents =
        alreadyPaidCents + paymentCents;

    const status =
        newPaidCents >= installmentCents
            ? "Paid"
            : "Partial";

    await connection.query(
        `UPDATE emi_installments
         SET paid_amount = ?,
             status = ?
         WHERE id = ?`,
        [
            newPaidCents / 100,
            status,
            installment.id
        ]
    );

    // Partial হলে এই installment-এর ID save করা হবে।
    if (status === "Partial") {
        partiallyPaidInstallmentId = installment.id;
    }

    remainingPaymentCents -= paymentCents;
}

// সম্পূর্ণ payment allocate না হলে rollback হবে।
if (remainingPaymentCents > 0) {
    throw new Error(
        "Unable to allocate payment to EMI installments."
    );
}

// ----------------------------------
// REDISTRIBUTE PARTIAL INSTALLMENT
// ----------------------------------

// Partial installment-এর বাকি টাকা
// পরবর্তী unpaid মাসগুলোর মধ্যে ভাগ হবে।
if (partiallyPaidInstallmentId !== null) {

    await redistributePartialInstallment(
        connection,
        saleId,
        partiallyPaidInstallmentId
    );
}

            // ----------------------------------
            // SAVE PAYMENT HISTORY
            // ----------------------------------

            await connection.query(
                `INSERT INTO payments
                (
                    sale_id,
                    amount,
                    payment_method,
                    payment_date,
                    received_by_employee_id,
                    received_by_owner_id,
                    received_by_name,
                    received_by_role,
                    notes
                )
                VALUES (?, ?, 'Cash', NOW(), ?, ?, ?, ?, ?)`,
                [
                    saleId,
                    amount,
                    employeeId,
                    ownerId,
                    receiverName,
                    req.user.role,
                    notes
                ]
            );

            // ----------------------------------
            // UPDATE SALE BALANCE
            // ----------------------------------

            const newPaidAmount = roundMoney(
                totalPaid + amount
            );

            const newDueAmount = roundMoney(
                totalAmount - newPaidAmount
            );

            const newStatus =
                newDueAmount <= 0 ? "Completed" : "Pending";

            await connection.query(
                `UPDATE sales
                 SET paid_amount = ?,
                     due_amount = ?,
                     status = ?
                 WHERE id = ?`,
                [
                    newPaidAmount,
                    newDueAmount,
                    newStatus,
                    saleId
                ]
            );

            // ----------------------------------
            // UPDATED INSTALLMENT SCHEDULE
            // ----------------------------------

            const updatedInstallments = await getRows(
                `SELECT *
                 FROM emi_installments
                 WHERE sale_id = ?
                 ORDER BY installment_number ASC`,
                [saleId],
                connection
            );

            // সব সফল হলে commit।
            await connection.commit();

            return res.status(201).json({
                success: true,
                message: "Payment collected successfully.",

                payment: {
                    sale_id: saleId,
                    payment_amount: amount,
                    payment_method: "Cash",
                    received_by_name: receiverName,
                    received_by_role: req.user.role,
                    total_amount: totalAmount,
                    total_paid: newPaidAmount,
                    due_amount: newDueAmount,
                    status: newStatus
                },

                installments: updatedInstallments
            });

        } catch (error) {

            if (connection) {
                await connection.rollback();
            }

            console.error("EMI Payment Error:", error);

            const isDatabaseError = Boolean(
                error.code &&
                ![
                    "ER_DUP_ENTRY",
                    "ER_NO_REFERENCED_ROW_2",
                    "ER_BAD_NULL_ERROR"
                ].includes(error.code)
            );

            return res.status(isDatabaseError ? 500 : 400).json({
                success: false,
                message: isDatabaseError
                    ? "Database error. Unable to collect payment."
                    : error.message || "Failed to collect payment."
            });

        } finally {

            if (connection) {
                connection.release();
            }
        }
    }
);


// ======================================
// EXPORT ROUTER
// ======================================

module.exports = router;