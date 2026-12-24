
/* =============================================
   EMPLOYEE STOCK MANAGEMENT
   =============================================

   Features:
   1. View branch stock
   2. Add new product
   3. Add stock quantity
   4. Update stock quantity
   5. Search products
   6. Display employee and branch information

   Employee branch security is enforced by backend JWT.
============================================= */

// Run the page after HTML loads.
document.addEventListener("DOMContentLoaded", initializeStockPage);

// Store data loaded from the database.
let stockList = [];
let productList = [];
let categoryList = [];

// Short helper to select HTML elements.
const $ = (id) => document.getElementById(id);


// =============================================
// COMMON HELPERS
// =============================================

// Escape special characters before displaying database data.
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// Format prices in Bangladeshi Taka.
function formatMoney(amount) {
    return "৳" + Number(amount || 0).toLocaleString("en-BD", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}


// =============================================
// SIDEBAR
// =============================================

function setupSidebar() {

    $("menuToggle")?.addEventListener("click", () => {
        $("sidebar")?.classList.toggle("show");
    });
}


// =============================================
// LOGOUT
// =============================================

function setupLogout() {

    $("logoutBtn")?.addEventListener("click", event => {

        event.preventDefault();

        // Remove JWT token during intentional logout.
        localStorage.removeItem("token");

        // Return to login page.
        window.location.href = "../../index.html";
    });
}


// =============================================
// MESSAGE HELPERS
// =============================================

function showMessage(elementId, message, type = "error") {

    const element = $(elementId);

    if (!element) return;

    element.textContent = message;
    element.className = `form-message ${type}`;
}


function clearMessage(elementId) {

    const element = $(elementId);

    if (!element) return;

    element.textContent = "";
    element.className = "form-message";
}


// =============================================
// MODAL HELPERS
// =============================================

function openModal(id) {
    $(id)?.classList.add("show");
}


function closeModal(id) {
    $(id)?.classList.remove("show");
}


// =============================================
// INITIALIZE STOCK PAGE
// =============================================

async function initializeStockPage() {

    // Setup all page events.
    setupSidebar();
    setupLogout();
    setupModals();

    // Get JWT token.
    const token = localStorage.getItem("token");

    // Redirect only when token is missing.
    if (!token) {
        window.location.href = "../../index.html";
        return;
    }

    try {

        // Get logged-in employee information.
        const profileResult = await apiRequest("/auth/me");

        console.log("Employee Profile Response:", profileResult);

        // Support different response structures.
        const employee =
            profileResult.employee ||
            profileResult.user ||
            profileResult.data?.employee ||
            profileResult.data?.user ||
            profileResult.data;

        // Check employee information.
        // Do not require employee.role here because
        // some /auth/me responses do not return the role.
        if (!employee || !employee.name) {

            throw new Error(
                "Employee information could not be loaded from database."
            );
        }

        // Display employee name and branch.
        updateEmployeeInfo(employee);

        // Load stock information.
        await loadStock();

    } catch (error) {

        console.error("Stock initialization error:", error);

        // Do not delete JWT token for temporary API errors.
        // Display the error so we can identify the problem.
        const table = $("stockTableBody");

        if (table) {
            table.innerHTML = `
                <tr>
                    <td colspan="9" class="empty-message">
                        ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;
        }

        alert("Stock Management Error: " + error.message);
    }
}


// =============================================
// EMPLOYEE INFORMATION
// =============================================

function updateEmployeeInfo(employee) {

    // Get employee name.
    const employeeName = employee.name || "Employee";

    // Get branch name.
    const branch =
        employee.branch ||
        employee.branch_name ||
        "Branch not found";

    // Display employee name in topbar.
    if ($("employeeName")) {
        $("employeeName").textContent = employeeName;
    }

    // Display branch in topbar.
    if ($("employeeBranch")) {
        $("employeeBranch").textContent = branch;
    }

    // Display branch in branch information banner.
    if ($("branchName")) {
        $("branchName").textContent = branch;
    }
}


// =============================================
// MODAL EVENTS
// =============================================

function setupModals() {

    // -----------------------------------------
    // ADD PRODUCT MODAL
    // -----------------------------------------

    $("addProductBtn")?.addEventListener("click", async () => {

        $("addProductForm")?.reset();

        clearMessage("addProductMessage");

        openModal("addProductModal");

        await loadCategories();
    });

    $("closeProductModal")?.addEventListener("click", () => {
        closeModal("addProductModal");
    });

    $("cancelProduct")?.addEventListener("click", () => {
        closeModal("addProductModal");
    });

    $("addProductModal")?.addEventListener("click", event => {

        if (event.target.id === "addProductModal") {
            closeModal("addProductModal");
        }
    });


    // -----------------------------------------
    // ADD STOCK MODAL
    // -----------------------------------------

    $("addStockBtn")?.addEventListener("click", async () => {

        $("addStockForm")?.reset();

        clearMessage("addStockMessage");

        openModal("addStockModal");

        await populateProductDropdown();
    });

    $("closeAddModal")?.addEventListener("click", () => {
        closeModal("addStockModal");
    });

    $("cancelAddStock")?.addEventListener("click", () => {
        closeModal("addStockModal");
    });

    $("addStockModal")?.addEventListener("click", event => {

        if (event.target.id === "addStockModal") {
            closeModal("addStockModal");
        }
    });


    // -----------------------------------------
    // UPDATE STOCK MODAL
    // -----------------------------------------

    $("closeUpdateModal")?.addEventListener("click", () => {
        closeModal("updateStockModal");
    });

    $("cancelUpdateStock")?.addEventListener("click", () => {
        closeModal("updateStockModal");
    });

    $("updateStockModal")?.addEventListener("click", event => {

        if (event.target.id === "updateStockModal") {
            closeModal("updateStockModal");
        }
    });


    // -----------------------------------------
    // REFRESH AND SEARCH
    // -----------------------------------------

    $("refreshBtn")?.addEventListener("click", loadStock);

    $("searchInput")?.addEventListener("input", renderStock);


    // -----------------------------------------
    // FORM SUBMISSIONS
    // -----------------------------------------

    $("addProductForm")?.addEventListener("submit", addProduct);

    $("addStockForm")?.addEventListener("submit", addStock);

    $("updateStockForm")?.addEventListener("submit", updateStock);
}


// =============================================
// LOAD STOCK
// =============================================

async function loadStock() {

    const table = $("stockTableBody");

    // Check whether stock table exists.
    if (!table) {
        console.error("stockTableBody element not found!");
        return;
    }

    table.innerHTML = `
        <tr>
            <td colspan="9" class="empty-message">
                Loading stock...
            </td>
        </tr>
    `;

    try {

        // Backend automatically filters employee branch
        // using the branch_id stored in JWT.
        const result = await apiRequest("/stock");

        stockList = result.stock || [];

        // Update summary cards.
        updateSummary();

        // Display stock table.
        renderStock();

        // Refresh product dropdown data.
        await populateProductDropdown();

    } catch (error) {

        console.error("Stock loading error:", error);

        table.innerHTML = `
            <tr>
                <td colspan="9" class="empty-message">
                    ${escapeHTML(error.message)}
                </td>
            </tr>
        `;
    }
}


// =============================================
// LOAD CATEGORIES
// =============================================

async function loadCategories() {

    const select = $("newProductCategory");

    if (!select) return;

    select.innerHTML = `
        <option value="">Loading categories...</option>
    `;

    try {

        // Fetch categories from backend.
        const result = await apiRequest("/products/categories");

        // Keep only active categories.
        categoryList = (result.categories || []).filter(category => {

            return String(category.status || "").toLowerCase() === "active";
        });

        // Display categories in dropdown.
        select.innerHTML = `
            <option value="">Select Category</option>

            ${categoryList.map(category => `
                <option value="${Number(category.id)}">
                    ${escapeHTML(category.name)}
                </option>
            `).join("")}
        `;

        if (categoryList.length === 0) {

            select.innerHTML = `
                <option value="">No active categories available</option>
            `;
        }

    } catch (error) {

        console.error("Category loading error:", error);

        select.innerHTML = `
            <option value="">Could not load categories</option>
        `;

        showMessage(
            "addProductMessage",
            "Category loading failed: " + error.message
        );
    }
}


// =============================================
// UPDATE SUMMARY CARDS
// =============================================

function updateSummary() {

    // Total products in the employee's branch.
    const totalProducts = stockList.length;

    // Calculate total available quantity.
    const totalQuantity = stockList.reduce(
        (total, item) => total + Number(item.quantity || 0),
        0
    );

    // Count out-of-stock products.
    const outOfStock = stockList.filter(
        item => Number(item.quantity) === 0
    ).length;

    // Count low-stock products.
    const lowStock = stockList.filter(item => {

        return Number(item.quantity) > 0 &&
            Number(item.quantity) <= Number(item.low_stock_limit || 0);

    }).length;

    if ($("totalProducts")) {
        $("totalProducts").textContent = totalProducts;
    }

    if ($("totalQuantity")) {
        $("totalQuantity").textContent = totalQuantity;
    }

    if ($("lowStockCount")) {
        $("lowStockCount").textContent = lowStock;
    }

    if ($("outOfStockCount")) {
        $("outOfStockCount").textContent = outOfStock;
    }
}


// =============================================
// RENDER STOCK TABLE
// =============================================

function renderStock() {

    const table = $("stockTableBody");

    if (!table) return;

    // Get search text.
    const search = $("searchInput")?.value.trim().toLowerCase() || "";

    // Filter product code and product name.
    const filtered = stockList.filter(item => {

        const code = String(item.product_code || "").toLowerCase();

        const name = String(item.product_name || "").toLowerCase();

        return code.includes(search) || name.includes(search);
    });

    // Update product count.
    if ($("stockCount")) {
        $("stockCount").textContent = `${filtered.length} Products`;
    }

    if (filtered.length === 0) {

        table.innerHTML = `
            <tr>
                <td colspan="9" class="empty-message">
                    No stock records found.
                </td>
            </tr>
        `;

        return;
    }

    // Create table rows.
    table.innerHTML = filtered.map(item => {

        const quantity = Number(item.quantity || 0);

        const limit = Number(item.low_stock_limit || 0);

        let status = "Available";

        let statusClass = "status-available";

        if (quantity === 0) {

            status = "Out of Stock";

            statusClass = "status-out";

        } else if (quantity <= limit) {

            status = "Low Stock";

            statusClass = "status-low";
        }

        return `
            <tr>

                <td>${escapeHTML(item.product_code || "-")}</td>

                <td>${escapeHTML(item.product_name || "-")}</td>

                <td>${escapeHTML(item.category_name || "-")}</td>

                <td>${formatMoney(item.purchase_price)}</td>

                <td>${formatMoney(item.selling_price)}</td>

                <td>${quantity}</td>

                <td>${limit}</td>

                <td>
                    <span class="stock-status ${statusClass}">
                        ${status}
                    </span>
                </td>

                <td>
                    <button
                        class="update-btn"
                        data-id="${Number(item.id)}"
                        type="button"
                    >
                        <i class="fa-solid fa-pen"></i>
                        Update
                    </button>
                </td>

            </tr>
        `;

    }).join("");

    // Attach events to dynamically created Update buttons.
    table.querySelectorAll(".update-btn").forEach(button => {

        button.addEventListener("click", () => {

            openUpdateModal(Number(button.dataset.id));

        });
    });
}


// =============================================
// LOAD PRODUCTS FOR ADD STOCK
// =============================================

async function populateProductDropdown() {

    const select = $("productSelect");

    if (!select) return;

    try {

        // Fetch all products.
        const result = await apiRequest("/products");

        const products = result.products || [];

        // Keep active products only.
        // Products already in inventory are also included.
        productList = products.filter(product => {

            return String(product.status || "").toLowerCase() === "active";

        });

        // Build product dropdown.
        select.innerHTML = `
            <option value="">Select Product</option>

            ${productList.map(product => `
                <option value="${Number(product.id)}">
                    ${escapeHTML(product.product_code)} -
                    ${escapeHTML(product.name)}
                </option>
            `).join("")}
        `;

        if (productList.length === 0) {

            select.innerHTML = `
                <option value="">No active products available</option>
            `;
        }

    } catch (error) {

        console.error("Product dropdown error:", error);

        select.innerHTML = `
            <option value="">Could not load products</option>
        `;
    }
}


// =============================================
// ADD NEW PRODUCT
// =============================================

async function addProduct(event) {

    event.preventDefault();

    clearMessage("addProductMessage");

    // Collect product information.
    const categoryId = Number($("newProductCategory")?.value);

    const productCode = $("newProductCode")?.value.trim().toUpperCase();

    const name = $("newProductName")?.value.trim();

    const purchasePrice = Number($("newPurchasePrice")?.value);

    const sellingPrice = Number($("newSellingPrice")?.value);

    const description = $("newProductDescription")?.value.trim();

    // Validate required information.
    if (
        !categoryId ||
        !productCode ||
        !name ||
        !Number.isFinite(purchasePrice) ||
        !Number.isFinite(sellingPrice) ||
        purchasePrice < 0 ||
        sellingPrice < 0
    ) {

        showMessage(
            "addProductMessage",
            "Please provide valid product information."
        );

        return;
    }

    // Verify selected category.
    const selectedCategory = categoryList.find(
        category => Number(category.id) === categoryId
    );

    if (!selectedCategory) {

        showMessage(
            "addProductMessage",
            "Please select a valid active category."
        );

        return;
    }

    const button = $("addProductForm")?.querySelector('[type="submit"]');

    if (!button) return;

    button.disabled = true;

    button.textContent = "Saving Product...";

    try {

        // Send product information to backend.
        // Backend creates the product and an initial zero-quantity
        // inventory row for the employee's assigned branch.
        const result = await apiRequest("/products", "POST", {

            category_id: categoryId,

            product_code: productCode,

            name: name,

            description: description || null,

            purchase_price: purchasePrice,

            selling_price: sellingPrice

        });

        showMessage(
            "addProductMessage",
            result.message || "Product created successfully.",
            "success"
        );

        // Refresh stock table and dropdown.
        await loadStock();

        // Close modal after successful save.
        setTimeout(() => {

            closeModal("addProductModal");

            $("addProductForm")?.reset();

        }, 800);

    } catch (error) {

        console.error("Add product error:", error);

        showMessage(
            "addProductMessage",
            error.message || "Failed to create product."
        );

    } finally {

        button.disabled = false;

        button.innerHTML = `
            <i class="fa-solid fa-check"></i>
            Save Product
        `;
    }
}


// =============================================
// ADD STOCK
// =============================================

async function addStock(event) {

    event.preventDefault();

    clearMessage("addStockMessage");

    // Get product and quantity.
    const productId = Number($("productSelect")?.value);

    const quantity = Number($("addQuantity")?.value);

    // Validate values.
    if (
        !Number.isInteger(productId) ||
        productId <= 0 ||
        !Number.isInteger(quantity) ||
        quantity <= 0
    ) {

        showMessage(
            "addStockMessage",
            "Please select a product and enter a valid quantity."
        );

        return;
    }

    const button = $("addStockForm")?.querySelector('[type="submit"]');

    if (!button) return;

    button.disabled = true;

    button.textContent = "Adding...";

    try {

        // Backend gets employee branch from JWT.
        const result = await apiRequest("/stock", "POST", {

            product_id: productId,

            quantity: quantity

        });

        showMessage(
            "addStockMessage",
            result.message || "Stock added successfully.",
            "success"
        );

        // Refresh stock records.
        await loadStock();

        setTimeout(() => {
            closeModal("addStockModal");
        }, 700);

    } catch (error) {

        console.error("Add stock error:", error);

        showMessage("addStockMessage", error.message);

    } finally {

        button.disabled = false;

        button.innerHTML = `
            <i class="fa-solid fa-check"></i>
            Add Stock
        `;
    }
}


// =============================================
// OPEN UPDATE STOCK MODAL
// =============================================

function openUpdateModal(stockId) {

    // Find selected stock item.
    const item = stockList.find(
        stock => Number(stock.id) === Number(stockId)
    );

    if (!item) return;

    // Fill modal with existing information.
    $("updateStockId").value = item.id;

    $("updateProductName").value = item.product_name || "";

    $("currentQuantity").value = item.quantity || 0;

    $("newQuantity").value = item.quantity || 0;

    clearMessage("updateStockMessage");

    openModal("updateStockModal");
}


// =============================================
// UPDATE STOCK
// =============================================

async function updateStock(event) {

    event.preventDefault();

    clearMessage("updateStockMessage");

    // Get stock ID and new quantity.
    const stockId = Number($("updateStockId")?.value);

    const quantity = Number($("newQuantity")?.value);

    // Validate quantity.
    if (
        !Number.isInteger(stockId) ||
        stockId <= 0 ||
        !Number.isInteger(quantity) ||
        quantity < 0
    ) {

        showMessage(
            "updateStockMessage",
            "Please enter a valid quantity."
        );

        return;
    }

    const button = $("updateStockForm")?.querySelector('[type="submit"]');

    if (!button) return;

    button.disabled = true;

    button.textContent = "Updating...";

    try {

        // Backend verifies that the record belongs to
        // the employee's assigned branch.
        const result = await apiRequest(
            `/stock/${stockId}`,
            "PUT",
            {
                quantity: quantity
            }
        );

        showMessage(
            "updateStockMessage",
            result.message || "Stock updated successfully.",
            "success"
        );

        // Refresh stock table.
        await loadStock();

        setTimeout(() => {
            closeModal("updateStockModal");
        }, 700);

    } catch (error) {

        console.error("Update stock error:", error);

        showMessage("updateStockMessage", error.message);

    } finally {

        button.disabled = false;

        button.innerHTML = `
            <i class="fa-solid fa-check"></i>
            Update Quantity
        `;
    }
}
