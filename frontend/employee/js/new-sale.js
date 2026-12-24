
/* ============================================================
   EMPLOYEE NEW SALE - POS SYSTEM

   This file controls:
   1. Employee profile and branch information
   2. Product search and category filtering
   3. Shopping cart and stock validation
   4. Customer search and registration
   5. Coupon application
   6. Employee discount and approval requests
   7. Cash and EMI payment
   8. Sale creation and approved sale completion
   9. Invoice generation and printing

   IMPORTANT:
   Backend is the final authority for prices, discounts,
   coupons, EMI interest, payments and stock deduction.
============================================================ */


/* ============================================================
   1. GLOBAL VARIABLES
============================================================ */

// Store employee information received from the backend.
let employeeInfo = null;

// Store Owner-configured sales settings.
let saleConfig = {
    maxDiscount: 10,
    allowCoupons: "yes",
    emiInterest: 0,
    emiTenures: [3, 6, 9, 12]
};

// Store products available in the employee's branch.
let availableProducts = [];

// Store products currently added to the cart.
let cartItems = [];

// Store product categories.
let categories = ["All"];

// Store selected category.
let selectedCategory = "All";

// Store selected customer.
let selectedCustomer = null;

// Store customers loaded from the database.
let customerList = [];

// Default payment type.
let paymentType = "Cash";

// Store the applied coupon code.
let appliedCoupon = "";

// Prevent multiple sale submissions.
let isSubmittingSale = false;


/* ============================================================
   2. COMMON HELPER FUNCTIONS
============================================================ */

// Shortcut for selecting an HTML element by ID.
const $ = (id) => document.getElementById(id);


// Format money using Bangladeshi Taka.
const formatMoney = (amount) => {
    return "৳" + Number(amount || 0).toLocaleString("en-BD", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
};


// Escape HTML before displaying database values.
const escapeHTML = (value) => {
    return String(value ?? "").replace(/[&<>"']/g, (character) => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return entities[character];
    });
};


// Display a message without removing existing CSS classes.
const showMessage = (elementId, message, type = "error") => {
    const element = $(elementId);

    if (!element) return;

    element.textContent = message;

    element.classList.remove("error", "success", "warning");
    element.classList.add("message", type);

    element.style.display = "block";
};


// Hide a message.
const hideMessage = (elementId) => {
    const element = $(elementId);

    if (!element) return;

    element.textContent = "";
    element.style.display = "none";

    element.classList.remove("error", "success", "warning");
};


// Normalize Bangladesh phone numbers.
const normalizePhone = (value) => {
    let phone = String(value || "").replace(/\D/g, "");

    if (phone.startsWith("880")) {
        phone = "0" + phone.slice(3);
    }

    return /^01[3-9]\d{8}$/.test(phone) ? phone : null;
};


// Read array data from different possible API response shapes.
const getArrayResponse = (result, keys = []) => {
    if (Array.isArray(result)) return result;

    for (const key of keys) {
        if (Array.isArray(result?.[key])) {
            return result[key];
        }
    }

    return [];
};


// Get the logged-in employee session.
const getLoginSession = () => {
    try {
        return JSON.parse(
            localStorage.getItem("de_furniture_session") || "{}"
        );
    } catch (error) {
        return {};
    }
};


// Display API error messages.
const getErrorMessage = (error, fallback) => {
    return error?.message || fallback;
};


/* ============================================================
   3. PAGE INITIALIZATION
============================================================ */

document.addEventListener("DOMContentLoaded", initializeNewSale);


async function initializeNewSale() {
    try {

        // Check whether the employee is logged in.
        const token = localStorage.getItem("token");

        if (!token) {
            window.location.href = "../../index.html";
            return;
        }

        // Set up page events.
        setupSidebar();
        setupModals();
        setupSaleEvents();

        // Load employee information.
        await loadEmployeeProfile();

        // Load Owner-configured sales settings.
        await loadSaleConfig();

        // Load products from assigned branch.
        await loadBranchProducts();

        // Load customers from database.
        await loadCustomers();

        // Load discount approval requests.
        await loadApprovalRequests();

        // Display initial cart and summary.
        renderCart();
        updateSaleSummary();
        updateProductStats();

        // Keep button disabled until product and customer are selected.
        updateCompleteSaleButton();

    } catch (error) {

        console.error("New Sale Initialization Error:", error);

        showMessage(
            "saleMsg",
            getErrorMessage(error, "Unable to initialize New Sale page.")
        );
    }
}


/* ============================================================
   4. EMPLOYEE PROFILE
============================================================ */

async function loadEmployeeProfile() {

    const session = getLoginSession();

    let user = null;

    try {

        const result = await apiRequest("/auth/me");

        user =
            result?.user ||
            result?.employee ||
            result?.data?.user ||
            result?.data?.employee ||
            result?.data ||
            null;

    } catch (error) {

        console.error("Employee Profile API Error:", error);
    }

    // Use session information if API data is unavailable.
    user = user || session;

    if (!user || Object.keys(user).length === 0) {
        throw new Error("Unable to load employee information.");
    }

    employeeInfo = user;

    const employeeName =
        user.name ||
        user.full_name ||
        user.employee_name ||
        session.name ||
        session.full_name ||
        "Employee";

    const employeeRole =
        user.role ||
        user.role_name ||
        user.designation ||
        session.role ||
        session.role_name ||
        "Employee";

    const branch = user.branch;

    const branchName =
        user.branch_name ||
        user.assigned_branch_name ||
        (typeof branch === "object"
            ? branch?.branch_name || branch?.name
            : branch) ||
        session.branch_name ||
        session.assigned_branch_name ||
        session.branch ||
        "Assigned Branch";

    // Update top-right employee name.
    if ($("topEmployeeName")) {
        $("topEmployeeName").textContent = employeeName;
    }

    // Update top-right employee role.
    if ($("employeeRole")) {
        $("employeeRole").textContent = employeeRole;
    }

    // Update assigned branch banner.
    if ($("branchName")) {
        $("branchName").textContent = branchName;
    }

    console.log("Employee Profile Loaded:", {
        name: employeeName,
        role: employeeRole,
        branch: branchName
    });
}


/* ============================================================
   5. SIDEBAR AND LOGOUT
============================================================ */

function setupSidebar() {

    const menuToggle = $("menuToggle");
    const sidebar = document.querySelector(".sidebar");

    if (menuToggle && sidebar) {
        menuToggle.addEventListener("click", () => {
            sidebar.classList.toggle("active");
        });
    }

    const logoutLinks = document.querySelectorAll(
        '[data-action="logout"], .logout-btn, #logoutBtn'
    );

    logoutLinks.forEach((link) => {
        link.addEventListener("click", (event) => {
            event.preventDefault();

            localStorage.removeItem("token");
            localStorage.removeItem("de_furniture_session");

            window.location.href = "../../index.html";
        });
    });
}


/* ============================================================
   6. LOAD SALES CONFIGURATION
============================================================ */

async function loadSaleConfig() {

    const result = await apiRequest("/sales/config");

    const settings = result.settings || {};

    saleConfig.maxDiscount = Number(settings.maxDiscount ?? 10);

    saleConfig.allowCoupons = String(
        settings.allowCoupons ?? "yes"
    ).toLowerCase();

    saleConfig.emiInterest = Number(settings.emiInterest ?? 0);

    saleConfig.emiTenures = Array.isArray(settings.emiTenures)
        ? settings.emiTenures.map(Number)
        : [3, 6, 9, 12];

    if ($("discountLimitText")) {
        $("discountLimitText").textContent =
            `Maximum discount allowed: ${saleConfig.maxDiscount}%`;
    }

    // EMI interest is controlled by Owner.
    if ($("emiRate")) {
        $("emiRate").value = saleConfig.emiInterest;
        $("emiRate").readOnly = true;
    }

    // Populate available EMI durations.
    if ($("emiMonths")) {

        $("emiMonths").innerHTML = "";

        saleConfig.emiTenures.forEach((month) => {

            const option = document.createElement("option");

            option.value = month;
            option.textContent = `${month} Months`;

            $("emiMonths").appendChild(option);
        });
    }

    // Disable coupon usage if Owner disabled it.
    if (saleConfig.allowCoupons !== "yes") {

        if ($("couponInput")) {
            $("couponInput").disabled = true;
        }

        if ($("applyCoupon")) {
            $("applyCoupon").disabled = true;
        }

        showCouponMessage(
            "Coupon usage is disabled by Owner.",
            "error"
        );
    }
}


/* ============================================================
   7. LOAD PRODUCTS FROM EMPLOYEE BRANCH
============================================================ */

async function loadBranchProducts() {

    const result = await apiRequest("/stock");

    const stock = getArrayResponse(result, ["stock", "data"]);

    availableProducts = stock
        .filter(product => Number(product.quantity) > 0)
        .map(product => ({
            ...product,
            product_id: Number(product.product_id),
            selling_price: Number(product.selling_price),
            quantity: Number(product.quantity),
            low_stock_limit: Number(product.low_stock_limit || 5)
        }));

    categories = [
        "All",
        ...new Set(
            availableProducts.map(product => product.category_name || "Other")
        )
    ];

    if (!categories.includes(selectedCategory)) {
        selectedCategory = "All";
    }

    renderCategories();
    renderProducts();
    updateProductStats();
}


/* ============================================================
   8. PRODUCT CATEGORY FILTER
============================================================ */

function renderCategories() {

    const container = $("categoryChips");

    if (!container) return;

    container.innerHTML = categories.map(category => `
        <button
            type="button"
            class="category-chip ${selectedCategory === category ? "active" : ""}"
            data-category="${escapeHTML(category)}">
            ${escapeHTML(category)}
        </button>
    `).join("");

    container.querySelectorAll("[data-category]").forEach(button => {

        button.addEventListener("click", () => {

            selectedCategory = button.dataset.category;

            renderCategories();
            renderProducts();
        });
    });
}


/* ============================================================
   9. PRODUCT SEARCH AND DISPLAY
============================================================ */

function renderProducts() {

    const container = $("productList");

    if (!container) return;

    const searchValue = ($("productSearch")?.value || "")
        .trim()
        .toLowerCase();

    const filteredProducts = availableProducts.filter(product => {

        const matchesSearch =
            String(product.product_name || "").toLowerCase().includes(searchValue) ||
            String(product.product_code || "").toLowerCase().includes(searchValue);

        const matchesCategory =
            selectedCategory === "All" ||
            (product.category_name || "Other") === selectedCategory;

        return matchesSearch && matchesCategory;
    });

    if (filteredProducts.length === 0) {

        container.innerHTML = `
            <div class="empty-state">
                No products found.
            </div>
        `;

        return;
    }

    container.innerHTML = filteredProducts.map(product => {

        const lowStock =
            product.quantity <= product.low_stock_limit;

        return `
            <div class="product-card">

                <div class="product-info">
                    <h4>${escapeHTML(product.product_name)}</h4>

                    <p>
                        Code: ${escapeHTML(product.product_code)}
                    </p>

                    <p class="product-price">
                        ${formatMoney(product.selling_price)}
                    </p>

                    <p class="${lowStock ? "low-stock" : "stock-info"}">
                        Stock: ${product.quantity}
                    </p>
                </div>

                <button
                    type="button"
                    class="add-product-btn"
                    data-add-product="${product.product_id}"
                    ${product.quantity <= 0 ? "disabled" : ""}>
                    Add
                </button>

            </div>
        `;
    }).join("");

    container.querySelectorAll("[data-add-product]").forEach(button => {

        button.addEventListener("click", () => {

            const productId = Number(button.dataset.addProduct);

            addProductToCart(productId);
        });
    });
}


// Add a product to the shopping cart.
function addProductToCart(productId) {

    const product = availableProducts.find(
        item => item.product_id === productId
    );

    if (!product) {
        showMessage("saleMsg", "Product not found.");
        return;
    }

    const existingItem = cartItems.find(
        item => item.product_id === productId
    );

    const currentQuantity = existingItem
        ? existingItem.quantity
        : 0;

    if (currentQuantity + 1 > product.quantity) {

        showMessage(
            "saleMsg",
            `Only ${product.quantity} units are available for ${product.product_name}.`
        );

        return;
    }

    if (existingItem) {

        existingItem.quantity += 1;

    } else {

        cartItems.push({
            product_id: product.product_id,
            product_name: product.product_name,
            product_code: product.product_code,
            selling_price: product.selling_price,
            available_stock: product.quantity,
            quantity: 1
        });
    }

    hideMessage("saleMsg");

    renderCart();
    updateSaleSummary();
    updateProductStats();
}


/* ============================================================
   10. CART MANAGEMENT
============================================================ */

function renderCart() {

    const container = $("cartItems");

    if (!container) return;

    if (cartItems.length === 0) {

        container.innerHTML = `
            <div class="empty-cart">
                <p>Your cart is empty.</p>
                <small>Add products to create a sale.</small>
            </div>
        `;

        updateProductStats();
        return;
    }

    container.innerHTML = cartItems.map(item => `
        <div class="cart-item">

            <div class="cart-item-info">
                <h4>${escapeHTML(item.product_name)}</h4>
                <small>${escapeHTML(item.product_code)}</small>
                <p>${formatMoney(item.selling_price)} each</p>
            </div>

            <div class="cart-item-controls">

                <button
                    type="button"
                    data-decrease="${item.product_id}">
                    -
                </button>

                <span>${item.quantity}</span>

                <button
                    type="button"
                    data-increase="${item.product_id}">
                    +
                </button>

                <button
                    type="button"
                    data-remove="${item.product_id}">
                    Remove
                </button>

            </div>

            <strong>
                ${formatMoney(item.selling_price * item.quantity)}
            </strong>

        </div>
    `).join("");

    // Decrease quantity.
    container.querySelectorAll("[data-decrease]").forEach(button => {

        button.addEventListener("click", () => {
            changeCartQuantity(Number(button.dataset.decrease), -1);
        });
    });

    // Increase quantity.
    container.querySelectorAll("[data-increase]").forEach(button => {

        button.addEventListener("click", () => {
            changeCartQuantity(Number(button.dataset.increase), 1);
        });
    });

    // Remove product.
    container.querySelectorAll("[data-remove]").forEach(button => {

        button.addEventListener("click", () => {
            removeCartItem(Number(button.dataset.remove));
        });
    });

    updateProductStats();
}


// Change cart item quantity.
function changeCartQuantity(productId, change) {

    const item = cartItems.find(
        product => product.product_id === productId
    );

    if (!item) return;

    const newQuantity = item.quantity + change;

    if (newQuantity <= 0) {
        removeCartItem(productId);
        return;
    }

    if (newQuantity > item.available_stock) {

        showMessage(
            "saleMsg",
            `Available stock is only ${item.available_stock}.`
        );

        return;
    }

    item.quantity = newQuantity;

    renderCart();
    updateSaleSummary();
}


// Remove a product from cart.
function removeCartItem(productId) {

    cartItems = cartItems.filter(
        item => item.product_id !== productId
    );

    renderCart();
    updateSaleSummary();
}


/* ============================================================
   11. PRODUCT STATISTICS
============================================================ */

function updateProductStats() {

    if ($("statProducts")) {
        $("statProducts").textContent = availableProducts.length;
    }

    const totalCartQuantity = cartItems.reduce(
        (sum, item) => sum + item.quantity,
        0
    );

    if ($("statCart")) {
        $("statCart").textContent = totalCartQuantity;
    }

    if ($("cartCount")) {
        $("cartCount").textContent = totalCartQuantity;
    }

    if ($("statLow")) {

        const lowStockCount = availableProducts.filter(
            product => product.quantity <= product.low_stock_limit
        ).length;

        $("statLow").textContent = lowStockCount;
    }

    if ($("statStatus")) {
        $("statStatus").textContent = "Ready";
    }
}


/* ============================================================
   12. CUSTOMER MANAGEMENT
============================================================ */

async function loadCustomers() {

    const result = await apiRequest("/customers");

    customerList = getArrayResponse(
        result,
        ["customers", "data"]
    );
}


// Search customers by name or phone.
function searchCustomers() {

    const searchValue = ($("customerSearch")?.value || "")
        .trim()
        .toLowerCase();

    const container = $("customerResults");

    if (!container) return;

    if (!searchValue) {

        container.innerHTML = "";
        container.style.display = "none";

        return;
    }

    const matches = customerList.filter(customer => {

        return (
            String(customer.name || "").toLowerCase().includes(searchValue) ||
            String(customer.phone || "").includes(searchValue)
        );
    });

    container.style.display = "block";

    if (matches.length === 0) {

        container.innerHTML = `
            <div class="customer-result-empty">
                No customer found.
            </div>
        `;

        return;
    }

    container.innerHTML = matches.slice(0, 10).map(customer => `
        <div
            class="customer-result"
            data-customer-id="${Number(customer.id)}">

            <strong>${escapeHTML(customer.name)}</strong>
            <small>${escapeHTML(customer.phone)}</small>

        </div>
    `).join("");

    container.querySelectorAll("[data-customer-id]").forEach(element => {

        element.addEventListener("click", () => {

            const customerId = Number(element.dataset.customerId);

            const customer = customerList.find(
                item => Number(item.id) === customerId
            );

            if (customer) {
                selectCustomer(customer);
            }
        });
    });
}


// Select a customer for the current sale.
function selectCustomer(customer) {

    selectedCustomer = {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        address: customer.address || ""
    };

    // Show selected customer name in search field.
    if ($("customerSearch")) {
        $("customerSearch").value = customer.name;
    }

    // Display customer information.
    if ($("customerCard")) {

        $("customerCard").innerHTML = `
            <strong>${escapeHTML(customer.name)}</strong>
            <p>${escapeHTML(customer.phone)}</p>
            <small>${escapeHTML(customer.address || "")}</small>
        `;

        $("customerCard").style.display = "block";
    }

    // Hide customer search results.
    if ($("customerResults")) {
        $("customerResults").innerHTML = "";
        $("customerResults").style.display = "none";
    }

    // Update summary and enable Complete Sale if cart has products.
    updateSaleSummary();
}


// Save a new customer through the backend.
async function saveNewCustomer() {

    const name = $("cName")?.value.trim() || "";
    const rawPhone = $("cPhone")?.value || "";
    const address = $("cAddress")?.value.trim() || "";

    const phone = normalizePhone(rawPhone);

    if (!name) {
        showMessage("cMsg", "Customer name is required.");
        return;
    }

    if (!phone) {

        showMessage(
            "cMsg",
            "Enter a valid Bangladesh mobile number (013-019)."
        );

        return;
    }

    try {

        if ($("cSave")) {
            $("cSave").disabled = true;
        }

        const result = await apiRequest("/customers", "POST", {
            name,
            phone,
            address
        });

        const customer =
            result.customer ||
            result.data?.customer ||
            result.data ||
            result;

        if (!customer || !customer.id) {
            throw new Error("Customer could not be saved.");
        }

        // Refresh customer list.
        await loadCustomers();

        // Select the newly created customer.
        selectCustomer({
            id: customer.id,
            name: customer.name || name,
            phone: customer.phone || phone,
            address: customer.address || address
        });

        closeCustomerModal();

        showMessage(
            "saleMsg",
            "Customer saved successfully.",
            "success"
        );

    } catch (error) {

        showMessage(
            "cMsg",
            getErrorMessage(error, "Unable to save customer.")
        );

    } finally {

        if ($("cSave")) {
            $("cSave").disabled = false;
        }
    }
}


/* ============================================================
   13. CUSTOMER MODAL
============================================================ */

function openCustomerModal() {

    hideMessage("cMsg");

    if ($("customerModal")) {
        $("customerModal").style.display = "flex";
    }
}


function closeCustomerModal() {

    if ($("customerModal")) {
        $("customerModal").style.display = "none";
    }
}


/* ============================================================
   14. COUPON MANAGEMENT
============================================================ */

function showCouponMessage(message, type = "error") {

    const element = $("couponMsg");

    if (!element) return;

    element.textContent = message;

    element.classList.remove("error", "success", "warning");
    element.classList.add("coupon-message", type);

    element.style.display = "block";
}


function applyCoupon() {

    const code = ($("couponInput")?.value || "")
        .trim()
        .toUpperCase();

    if (saleConfig.allowCoupons !== "yes") {

        showCouponMessage(
            "Coupon usage is disabled by Owner.",
            "error"
        );

        return;
    }

    if (!code) {

        showCouponMessage(
            "Enter a coupon code.",
            "error"
        );

        return;
    }

    // Store coupon code for backend validation.
    appliedCoupon = code;

    showCouponMessage(
        "Coupon added. Final discount will be confirmed by the server when the sale is submitted.",
        "success"
    );

    updateSaleSummary();
}


function removeCoupon() {

    appliedCoupon = "";

    if ($("couponInput")) {
        $("couponInput").value = "";
    }

    showCouponMessage("Coupon removed.", "success");

    updateSaleSummary();
}


/* ============================================================
   15. SALE CALCULATION PREVIEW
============================================================ */

function calculateSaleAmounts() {

    // Calculate subtotal.
    const subtotal = cartItems.reduce(
        (sum, item) => sum + item.selling_price * item.quantity,
        0
    );

    // Read additional discount percentage.
    const extraDiscountPercent = Number(
        $("extraDiscount")?.value || 0
    );

    const extraDiscountAmount =
        subtotal * extraDiscountPercent / 100;

    // Coupon discount is confirmed by backend.
    const couponDiscount = 0;

    const discountedAmount = Math.max(
        0,
        subtotal - extraDiscountAmount
    );

    // Employee EMI interest comes from Owner settings.
    const interestRate = paymentType === "EMI"
        ? saleConfig.emiInterest
        : 0;

    const interestAmount =
        discountedAmount * interestRate / 100;

    const total = discountedAmount + interestAmount;

    return {
        subtotal: Number(subtotal.toFixed(2)),
        couponDiscount: Number(couponDiscount.toFixed(2)),
        extraDiscountAmount: Number(extraDiscountAmount.toFixed(2)),
        interestAmount: Number(interestAmount.toFixed(2)),
        total: Number(total.toFixed(2))
    };
}


/* ============================================================
   16. ENABLE / DISABLE COMPLETE SALE BUTTON
============================================================ */

function updateCompleteSaleButton() {

    const button = $("completeSale");

    if (!button) return;

    // Product এবং customer দুটোই select করতে হবে।
    const hasProducts = cartItems.length > 0;
    const hasCustomer = selectedCustomer !== null;

    // Submission চলাকালীন button disabled থাকবে।
    button.disabled =
        isSubmittingSale ||
        !hasProducts ||
        !hasCustomer;
}


/* ============================================================
   17. UPDATE SALE SUMMARY
============================================================ */

function updateSaleSummary() {

    const amounts = calculateSaleAmounts();

    if ($("subTotal")) {
        $("subTotal").textContent = formatMoney(amounts.subtotal);
    }

    if ($("couponAmt")) {
        $("couponAmt").textContent = formatMoney(amounts.couponDiscount);
    }

    if ($("extraAmt")) {
        $("extraAmt").textContent =
            formatMoney(amounts.extraDiscountAmount);
    }

    if ($("interestAmt")) {
        $("interestAmt").textContent =
            formatMoney(amounts.interestAmount);
    }

    if ($("finalTotal")) {
        $("finalTotal").textContent = formatMoney(amounts.total);
    }

    // Cash sales must be paid in full.
    if (paymentType === "Cash") {

        if ($("paidNow")) {
            $("paidNow").value = amounts.total.toFixed(2);
            $("paidNow").readOnly = true;
        }

    } else {

        if ($("paidNow")) {
            $("paidNow").readOnly = false;
        }
    }

    const paidAmount = paymentType === "Cash"
        ? amounts.total
        : Number($("paidNow")?.value || 0);

    const dueAmount = Math.max(
        0,
        amounts.total - paidAmount
    );

    // Display due amount.
    if ($("dueAmt")) {
        $("dueAmt").textContent = formatMoney(dueAmount);
    }

    // Display monthly EMI estimate.
    if ($("emiMonthly")) {

        const months = Number($("emiMonths")?.value || 0);

        const emiDue = paymentType === "EMI"
            ? dueAmount
            : 0;

        const monthly = months > 0
            ? emiDue / months
            : 0;

        $("emiMonthly").textContent = formatMoney(monthly);
    }

    // Update Complete Sale button status.
    updateCompleteSaleButton();
}


/* ============================================================
   18. PAYMENT TYPE
============================================================ */

function setPaymentType(type) {

    if (!["Cash", "EMI"].includes(type)) return;

    paymentType = type;

    // Update selected payment tab.
    document.querySelectorAll(".pay-tab").forEach(tab => {

        tab.classList.toggle(
            "active",
            tab.dataset.mode === type.toLowerCase()
        );
    });

    // Display EMI settings only for EMI sales.
    if ($("emiBox")) {
        $("emiBox").style.display =
            type === "EMI" ? "block" : "none";
    }

    if ($("paidNow")) {
        $("paidNow").readOnly = type === "Cash";
    }

    updateSaleSummary();
}


/* ============================================================
   19. VALIDATE SALE BEFORE SUBMISSION
============================================================ */

function validateSale() {

    if (!selectedCustomer) {
        return "Please select or add a customer.";
    }

    if (!selectedCustomer.name) {
        return "Customer name is required.";
    }

    if (!normalizePhone(selectedCustomer.phone)) {
        return "Customer phone number is invalid.";
    }

    if (cartItems.length === 0) {
        return "Please add at least one product.";
    }

    // Verify product stock before submitting.
    for (const item of cartItems) {

        const product = availableProducts.find(
            product => product.product_id === item.product_id
        );

        if (!product || item.quantity > product.quantity) {
            return `Insufficient stock for ${item.product_name}.`;
        }
    }

    const discount = Number($("extraDiscount")?.value || 0);

    if (
        !Number.isFinite(discount) ||
        discount < 0 ||
        discount > 100
    ) {
        return "Enter a valid additional discount percentage.";
    }

    // Validate EMI duration.
    if (
        paymentType === "EMI" &&
        !saleConfig.emiTenures.includes(
            Number($("emiMonths")?.value)
        )
    ) {
        return "Please select an allowed EMI duration.";
    }

    const amounts = calculateSaleAmounts();

    const paidAmount = paymentType === "Cash"
        ? amounts.total
        : Number($("paidNow")?.value || 0);

    if (
        !Number.isFinite(paidAmount) ||
        paidAmount < 0 ||
        paidAmount > amounts.total
    ) {
        return "Enter a valid initial payment amount.";
    }

    if (paymentType === "Cash" && paidAmount !== amounts.total) {
        return "Cash sales must be paid in full.";
    }

    if (
        appliedCoupon &&
        saleConfig.allowCoupons !== "yes"
    ) {
        return "Coupon usage is disabled by Owner.";
    }

    return null;
}


/* ============================================================
   20. CREATE SALE REQUEST DATA
============================================================ */

function createSaleData() {

    const extraDiscountPercent = Number(
        $("extraDiscount")?.value || 0
    );

    const data = {
        customer_name: selectedCustomer.name,
        customer_phone: normalizePhone(selectedCustomer.phone),
        customer_address: selectedCustomer.address || "",

        payment_type: paymentType,

        items: cartItems.map(item => ({
            product_id: item.product_id,
            quantity: item.quantity
        })),

        extra_discount_percent: extraDiscountPercent,

        // Backend controls actual Employee EMI interest.
        emi_interest_rate: saleConfig.emiInterest,

        paid_amount: paymentType === "Cash"
            ? calculateSaleAmounts().total
            : Number($("paidNow")?.value || 0),

        // Only Cash payment method is supported.
        payment_method: "Cash",

        coupon_code: appliedCoupon || null,

        notes: ""
    };

    if (paymentType === "EMI") {
        data.emi_months = Number($("emiMonths")?.value);
    }

    return data;
}


/* ============================================================
   21. SUBMIT NEW SALE
============================================================ */

async function submitSale() {

    if (isSubmittingSale) return;

    hideMessage("saleMsg");

    const validationError = validateSale();

    if (validationError) {
        showMessage("saleMsg", validationError);
        return;
    }

    try {

        isSubmittingSale = true;

        // Disable button during submission.
        updateCompleteSaleButton();

        if ($("completeSale")) {
            $("completeSale").innerHTML =
                '<i class="fas fa-spinner fa-spin"></i> Processing...';
        }

        const saleData = createSaleData();

        // Send sale data to backend.
        const result = await apiRequest(
            "/sales",
            "POST",
            saleData
        );

        // Employee discount may require Owner approval.
        if (result.approval_required) {

            showMessage(
                "saleMsg",
                result.message ||
                "Discount approval requested. Sale has not been completed.",
                "success"
            );

            await loadApprovalRequests();

            return;
        }

        if (!result.success || !result.sale) {
            throw new Error(
                result.message || "Sale could not be completed."
            );
        }

        const sale = result.sale;

        // Display invoice.
        await openInvoice(sale.id, sale);

        // Reset form after successful sale.
        resetSale();

        // Refresh stock and approval requests.
        await loadBranchProducts();
        await loadApprovalRequests();

        showMessage(
            "saleMsg",
            "Sale completed successfully.",
            "success"
        );

    } catch (error) {

        console.error("Sale Submission Error:", error);

        showMessage(
            "saleMsg",
            getErrorMessage(error, "Unable to complete sale.")
        );

    } finally {

        // Submission process finished.
        isSubmittingSale = false;

        // Restore button text and icon.
        if ($("completeSale")) {
            $("completeSale").innerHTML =
                '<i class="fas fa-check-circle"></i> Complete Sale';
        }

        // Enable button only when product and customer exist.
        updateCompleteSaleButton();
    }
}


/* ============================================================
   22. RESET SALE FORM
============================================================ */

function resetSale() {

    cartItems = [];
    selectedCustomer = null;
    appliedCoupon = "";

    // Clear customer search.
    if ($("customerSearch")) {
        $("customerSearch").value = "";
    }

    // Hide customer search results.
    if ($("customerResults")) {
        $("customerResults").innerHTML = "";
        $("customerResults").style.display = "none";
    }

    // Hide selected customer card.
    if ($("customerCard")) {
        $("customerCard").innerHTML = "";
        $("customerCard").style.display = "none";
    }

    // Clear coupon.
    if ($("couponInput")) {
        $("couponInput").value = "";
    }

    // Reset additional discount.
    if ($("extraDiscount")) {
        $("extraDiscount").value = "0";
    }

    // Reset initial payment.
    if ($("paidNow")) {
        $("paidNow").value = "0";
    }

    // Reset EMI duration.
    if ($("emiMonths") && saleConfig.emiTenures.length > 0) {
        $("emiMonths").value = saleConfig.emiTenures[0];
    }

    // Reset payment type.
    setPaymentType("Cash");

    renderCart();
    updateSaleSummary();
    updateProductStats();

    hideMessage("saleMsg");
    hideMessage("approvalMsg");
    hideMessage("couponMsg");
}


/* ============================================================
   23. LOAD APPROVAL REQUESTS
============================================================ */

async function loadApprovalRequests() {

    try {

        const result = await apiRequest("/approvals");

        const requests = getArrayResponse(
            result,
            ["requests", "data"]
        );

        // Only display Discount requests here.
        const discountRequests = requests.filter(
            request => request.request_type === "Discount"
        );

        renderApprovalRequests(discountRequests);

    } catch (error) {

        console.error("Approval Loading Error:", error);
    }
}


/* ============================================================
   24. DISPLAY APPROVED DISCOUNT REQUESTS
============================================================ */

function renderApprovalRequests(requests) {

    const saleLayout = document.querySelector(".sale-layout");

    if (!saleLayout) return;

    // Create approval section only once.
    let section = $("employeeApprovalSection");

    if (!section) {

        section = document.createElement("section");

        section.id = "employeeApprovalSection";
        section.className = "approval-section";

        saleLayout.parentNode.insertBefore(section, saleLayout);
    }

    const approvedRequests = requests.filter(request => {

        return (
            request.status === "Approved" &&
            !request.reference_id
        );
    });

    const pendingRequests = requests.filter(
        request => request.status === "Pending"
    );

    section.innerHTML = `
        <div class="section-heading">
            <h3>Discount Approval Requests</h3>
        </div>

        ${
            pendingRequests.length
                ? `
                    <p>
                        ${pendingRequests.length}
                        discount request(s) waiting for Owner review.
                    </p>
                `
                : ""
        }

        ${
            approvedRequests.length === 0
                ? `
                    <div class="empty-state">
                        No approved sale is waiting to be completed.
                    </div>
                `
                : approvedRequests.map(request => `
                    <div class="approval-card">

                        <div>
                            <strong>
                                Request #${Number(request.id)}
                            </strong>

                            <p>
                                Requested discount:
                                ${formatMoney(request.requested_amount)}
                            </p>

                            <span class="approval-status">
                                Approved
                            </span>
                        </div>

                        <button
                            type="button"
                            data-complete-approval="${Number(request.id)}">
                            Complete Sale
                        </button>

                    </div>
                `).join("")
        }
    `;

    // Bind approved sale buttons.
    section.querySelectorAll("[data-complete-approval]").forEach(button => {

        button.addEventListener("click", async () => {

            const requestId = Number(
                button.dataset.completeApproval
            );

            await completeApprovedSale(requestId, button);
        });
    });
}


/* ============================================================
   25. COMPLETE APPROVED SALE
============================================================ */

async function completeApprovedSale(requestId, button) {

    if (!requestId || button.disabled) return;

    try {

        button.disabled = true;
        button.textContent = "Processing...";

        // Backend retrieves original approved sale data.
        const result = await apiRequest(
            "/sales",
            "POST",
            {
                approval_request_id: requestId
            }
        );

        if (!result.success || !result.sale) {
            throw new Error(
                result.message || "Approved sale could not be completed."
            );
        }

        // Display invoice.
        await openInvoice(result.sale.id, result.sale);

        // Refresh stock and approvals.
        await loadBranchProducts();
        await loadApprovalRequests();

        showMessage(
            "saleMsg",
            "Approved sale completed successfully.",
            "success"
        );

    } catch (error) {

        console.error("Approved Sale Error:", error);

        showMessage(
            "saleMsg",
            getErrorMessage(error, "Unable to complete approved sale.")
        );

        button.disabled = false;
        button.textContent = "Complete Sale";
    }
}


/* ============================================================
   26. GET COMPLETE SALE DETAILS
============================================================ */

async function openInvoice(saleId, saleSummary = null) {

    let invoiceData = null;

    try {

        invoiceData = await apiRequest(`/sales/${saleId}`);

    } catch (error) {

        console.error("Invoice Details Error:", error);

        // Use sale response if details endpoint fails.
        invoiceData = {
            success: true,
            sale: saleSummary,
            items: []
        };
    }

    showInvoice(invoiceData, saleSummary);
}


/* ============================================================
   27. DISPLAY INVOICE
============================================================ */

function showInvoice(invoiceData, saleSummary = null) {

    const container = $("invoicePrint");

    if (!container) return;

    const sale = invoiceData.sale || saleSummary || {};

    const items = invoiceData.items || [];

    const paidAmount = Number(
        invoiceData.paid_amount ??
        sale.paid_amount ??
        0
    );

    const dueAmount = Number(
        invoiceData.due_amount ??
        sale.due_amount ??
        0
    );

    const branchName =
        sale.branch_name ||
        employeeInfo?.branch_name ||
        employeeInfo?.branch ||
        "Employee Branch";

    const customerName =
        sale.customer_name ||
        selectedCustomer?.name ||
        "Customer";

    const customerPhone =
        sale.customer_phone ||
        selectedCustomer?.phone ||
        "";

    const subtotal = Number(sale.subtotal || 0);
    const couponDiscount = Number(sale.coupon_discount || 0);
    const extraDiscount = Number(sale.extra_discount_amount || 0);
    const totalDiscount = Number(sale.discount_amount || 0);
    const interest = Number(sale.emi_interest_amount || 0);
    const total = Number(sale.total_amount || 0);

    const invoiceNumber =
        sale.invoice_number ||
        `SALE-${sale.id || ""}`;

    // Generate invoice product rows.
    const itemRows = items.length
        ? items.map(item => {

            const productName =
                item.product_name ||
                item.name ||
                "Product";

            const quantity = Number(item.quantity || 0);

            const unitPrice = Number(
                item.unit_price || item.price || 0
            );

            const lineTotal = Number(
                item.total_price ??
                (quantity * unitPrice)
            );

            return `
                <tr>
                    <td>${escapeHTML(productName)}</td>
                    <td>${quantity}</td>
                    <td>${formatMoney(unitPrice)}</td>
                    <td>${formatMoney(lineTotal)}</td>
                </tr>
            `;
        }).join("")
        : `
            <tr>
                <td colspan="4">
                    Product details are not available.
                </td>
            </tr>
        `;

    container.innerHTML = `
        <div class="invoice">

            <div class="invoice-header">
                <h2>Dhaka Electric & Furniture</h2>
                <p>Sales Invoice</p>
                <p>${escapeHTML(branchName)}</p>
            </div>

            <hr>

            <div class="invoice-details">

                <p>
                    <strong>Invoice:</strong>
                    ${escapeHTML(invoiceNumber)}
                </p>

                <p>
                    <strong>Date:</strong>
                    ${escapeHTML(
                        sale.sale_date
                            ? new Date(sale.sale_date).toLocaleString("en-BD")
                            : new Date().toLocaleString("en-BD")
                    )}
                </p>

                <p>
                    <strong>Customer:</strong>
                    ${escapeHTML(customerName)}
                </p>

                <p>
                    <strong>Phone:</strong>
                    ${escapeHTML(customerPhone)}
                </p>

                <p>
                    <strong>Sold By:</strong>
                    ${escapeHTML(sale.sold_by_name || employeeInfo?.name || "Employee")}
                </p>

            </div>

            <hr>

            <table class="invoice-table">

                <thead>
                    <tr>
                        <th>Product</th>
                        <th>Qty</th>
                        <th>Price</th>
                        <th>Total</th>
                    </tr>
                </thead>

                <tbody>
                    ${itemRows}
                </tbody>

            </table>

            <hr>

            <div class="invoice-summary">

                <p>
                    <span>Subtotal</span>
                    <strong>${formatMoney(subtotal)}</strong>
                </p>

                <p>
                    <span>Coupon Discount</span>
                    <strong>${formatMoney(couponDiscount)}</strong>
                </p>

                <p>
                    <span>Extra Discount</span>
                    <strong>${formatMoney(extraDiscount)}</strong>
                </p>

                <p>
                    <span>Total Discount</span>
                    <strong>${formatMoney(totalDiscount)}</strong>
                </p>

                <p>
                    <span>EMI Interest</span>
                    <strong>${formatMoney(interest)}</strong>
                </p>

                <p class="invoice-total">
                    <span>Grand Total</span>
                    <strong>${formatMoney(total)}</strong>
                </p>

                <p>
                    <span>Payment Type</span>
                    <strong>${escapeHTML(sale.payment_type || "Cash")}</strong>
                </p>

                ${
                    sale.payment_type === "EMI"
                        ? `
                            <p>
                                <span>EMI Duration</span>
                                <strong>${Number(sale.emi_months || 0)} Months</strong>
                            </p>

                            <p>
                                <span>Monthly Installment</span>
                                <strong>${formatMoney(sale.monthly_installment)}</strong>
                            </p>
                        `
                        : ""
                }

                <p>
                    <span>Paid Amount</span>
                    <strong>${formatMoney(paidAmount)}</strong>
                </p>

                <p>
                    <span>Due Amount</span>
                    <strong>${formatMoney(dueAmount)}</strong>
                </p>

                <p>
                    <span>Status</span>
                    <strong>${escapeHTML(sale.status || "Pending")}</strong>
                </p>

            </div>

            <hr>

            <div class="invoice-footer">
                <p>Thank you for shopping with us.</p>
                <small>Computer-generated invoice.</small>
            </div>

        </div>
    `;

    if ($("invoiceModal")) {
        $("invoiceModal").style.display = "flex";
    }
}


/* ============================================================
   28. INVOICE MODAL AND PRINTING
============================================================ */

function closeInvoiceModal() {

    if ($("invoiceModal")) {
        $("invoiceModal").style.display = "none";
    }
}


function printInvoice() {

    const invoiceContent = $("invoicePrint");

    if (!invoiceContent) return;

    const printWindow = window.open(
        "",
        "_blank",
        "width=900,height=700"
    );

    if (!printWindow) {

        showMessage(
            "saleMsg",
            "Please allow pop-ups to print the invoice."
        );

        return;
    }

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Dhaka Electric & Furniture Invoice</title>

            <style>
                body {
                    font-family: Arial, sans-serif;
                    padding: 25px;
                    color: #222;
                }

                .invoice {
                    max-width: 750px;
                    margin: auto;
                }

                .invoice-header,
                .invoice-footer {
                    text-align: center;
                }

                .invoice-details {
                    margin: 20px 0;
                }

                .invoice-table {
                    width: 100%;
                    border-collapse: collapse;
                    margin: 20px 0;
                }

                .invoice-table th,
                .invoice-table td {
                    border: 1px solid #ddd;
                    padding: 10px;
                    text-align: left;
                }

                .invoice-summary p {
                    display: flex;
                    justify-content: space-between;
                    margin: 8px 0;
                }

                .invoice-total {
                    font-size: 18px;
                    font-weight: bold;
                }

                @media print {
                    body {
                        padding: 0;
                    }
                }
            </style>
        </head>

        <body>
            ${invoiceContent.innerHTML}
        </body>
        </html>
    `);

    printWindow.document.close();

    printWindow.onload = () => {
        printWindow.focus();
        printWindow.print();
        printWindow.close();
    };
}


/* ============================================================
   29. MODAL EVENTS
============================================================ */

function setupModals() {

    // Open customer modal.
    if ($("newCustomerBtn")) {
        $("newCustomerBtn").addEventListener(
            "click",
            openCustomerModal
        );
    }

    // Support both customer modal close buttons.
    document.querySelectorAll(
        "#cCancel, #cCancelFooter"
    ).forEach(button => {

        button.addEventListener(
            "click",
            closeCustomerModal
        );
    });

    // Save new customer.
    if ($("cSave")) {
        $("cSave").addEventListener(
            "click",
            saveNewCustomer
        );
    }

    // Support both invoice modal close buttons.
    document.querySelectorAll(
        "#invoiceClose, #invoiceCloseFooter"
    ).forEach(button => {

        button.addEventListener(
            "click",
            closeInvoiceModal
        );
    });

    // Print invoice.
    if ($("invoicePrintBtn")) {
        $("invoicePrintBtn").addEventListener(
            "click",
            printInvoice
        );
    }
}


/* ============================================================
   30. ALL NEW SALE PAGE EVENTS
============================================================ */

function setupSaleEvents() {

    // Product search.
    if ($("productSearch")) {
        $("productSearch").addEventListener(
            "input",
            renderProducts
        );
    }

    // Customer search.
    if ($("customerSearch")) {
        $("customerSearch").addEventListener(
            "input",
            searchCustomers
        );
    }

    // Coupon application.
    if ($("applyCoupon")) {
        $("applyCoupon").addEventListener(
            "click",
            applyCoupon
        );
    }

    // Additional discount changes.
    if ($("extraDiscount")) {

        $("extraDiscount").addEventListener("input", () => {

            const value = Number($("extraDiscount").value || 0);

            // Above-limit discount requires Owner approval.
            if (value > saleConfig.maxDiscount) {

                showMessage(
                    "approvalMsg",
                    `This discount exceeds your ${saleConfig.maxDiscount}% limit. Owner approval will be required.`,
                    "warning"
                );

            } else {

                hideMessage("approvalMsg");
            }

            updateSaleSummary();
        });
    }

    // Initial EMI payment changes.
    if ($("paidNow")) {
        $("paidNow").addEventListener(
            "input",
            updateSaleSummary
        );
    }

    // EMI duration changes.
    if ($("emiMonths")) {
        $("emiMonths").addEventListener(
            "change",
            updateSaleSummary
        );
    }

    // Cash / EMI payment tabs.
    document.querySelectorAll(".pay-tab").forEach(tab => {

        tab.addEventListener("click", () => {

            const mode = tab.dataset.mode;

            if (mode === "cash") {
                setPaymentType("Cash");
            }

            if (mode === "emi") {
                setPaymentType("EMI");
            }
        });
    });

    // Clear cart.
    if ($("clearCart")) {

        $("clearCart").addEventListener("click", () => {

            cartItems = [];

            renderCart();
            updateSaleSummary();
            updateProductStats();

            hideMessage("saleMsg");
        });
    }

    // Complete sale.
    if ($("completeSale")) {
        $("completeSale").addEventListener(
            "click",
            submitSale
        );
    }

    // Set initial button status.
    updateCompleteSaleButton();
}
