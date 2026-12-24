

// =============================================
// EMPLOYEE DASHBOARD
// Loads employee dashboard data and displays
// the branch name saved during employee login.
// =============================================

document.addEventListener("DOMContentLoaded", () => {
    initializeDashboard();
});


// =============================================
// COMMON HELPER FUNCTIONS
// =============================================

// Convert a number into Bangladeshi Taka format.
const formatMoney = (amount) => {
    return "৳" + Number(amount || 0).toLocaleString("en-BD", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
};

// Escape special characters before displaying database values in HTML.
const escapeHTML = (value) => {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
};

// Get today's date in YYYY-MM-DD format.
function getLocalDate() {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

// Convert database date into DD/MM/YYYY format.
function formatDate(dateValue) {
    if (!dateValue) return "-";

    const date = String(dateValue).slice(0, 10);
    const parts = date.split("-");

    if (parts.length !== 3) {
        return escapeHTML(dateValue);
    }

    return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

// Select CSS class according to payment status.
function getStatusClass(status) {
    const value = String(status || "").toLowerCase();

    if (value === "paid" || value === "completed") {
        return "status-paid";
    }

    if (value === "pending" || value === "overdue") {
        return "status-pending";
    }

    if (value === "partial") {
        return "status-partial";
    }

    return "status-other";
}


// =============================================
// SIDEBAR
// =============================================

// Open and close the sidebar on mobile devices.
function setupSidebar() {
    const toggle = document.getElementById("menuToggle");
    const sidebar = document.getElementById("sidebar");

    if (toggle && sidebar) {
        toggle.addEventListener("click", () => {
            sidebar.classList.toggle("show");
        });
    }
}


// =============================================
// LOGOUT
// =============================================

// Remove login information and return to login page.
function setupLogout() {
    const logoutBtn = document.getElementById("logoutBtn");

    if (!logoutBtn) return;

    logoutBtn.addEventListener("click", (event) => {
        event.preventDefault();

        localStorage.removeItem("token");
        localStorage.removeItem("de_furniture_session");

        window.location.href = "../../index.html";
    });
}


// =============================================
// INITIALIZE DASHBOARD
// =============================================

async function initializeDashboard() {

    setupSidebar();
    setupLogout();

    // Get authentication token.
    const token = localStorage.getItem("token");

    // Get the session saved during login.
    let session = null;

    try {
        session = JSON.parse(
            localStorage.getItem("de_furniture_session") || "null"
        );
    } catch (error) {
        console.error("Invalid login session:", error);
    }

    // Only logged-in employees can access this dashboard.
    if (!token || !session || session.role !== "Employee" || !session.employee) {
        window.location.href = "../../index.html";
        return;
    }

    // Use the employee information saved during login.
    const employee = session.employee;

    // Display employee name and the branch entered during login.
    updateEmployeeInfo(employee);

    try {

        // Load dashboard information from the backend.
        const [
            dashboardResult,
            todayResult,
            summaryResult,
            stockResult,
            emiDueResult
        ] = await Promise.all([

            // Overall dashboard data for the employee's assigned branch.
            apiRequest("/reports/dashboard"),

            // Today's sales data.
            apiRequest(
                `/reports/dashboard?from=${getLocalDate()}&to=${getLocalDate()}`
            ),

            // Sales and payment summary.
            apiRequest("/reports/summary"),

            // Stock information for the employee's branch.
            apiRequest("/reports/stock"),

            // EMI outstanding information.
            apiRequest("/reports/emi-due")
        ]);

        // Extract dashboard information.
        const dashboard = dashboardResult.dashboard || {};
        const todayDashboard = todayResult.dashboard || {};
        const summary = summaryResult.summary || {};

        const stock = stockResult.stock || [];
        const lowStock = dashboardResult.lowStock || [];
        const recentSales = dashboardResult.recentSales || [];

        // Display total sales.
        document.getElementById("totalSales").textContent =
            formatMoney(dashboard.totalSales);

        // Display today's sales.
        document.getElementById("todaySales").textContent =
            formatMoney(todayDashboard.totalSales);

        // Display total inventory product rows.
        document.getElementById("totalProducts").textContent =
            stock.length;

        // Display low-stock product count.
        document.getElementById("lowStock").textContent =
            lowStock.length;

        // Display EMI collection amount.
        document.getElementById("emiCollected").textContent =
            formatMoney(summary.emiReceived);

        // Display outstanding EMI amount.
        document.getElementById("emiDue").textContent =
            formatMoney(emiDueResult.totalDue);

        // Display low-stock products.
        renderLowStock(lowStock);

        // Display recent sales transactions.
        renderRecentSales(recentSales);

    } catch (error) {

        console.error("Dashboard loading error:", error);

        alert("Dashboard data load korte problem hoyeche: " + error.message);
    }
}


// =============================================
// EMPLOYEE NAME AND BRANCH
// =============================================

function updateEmployeeInfo(employee) {

    // Get employee name from the login session.
    const name = employee.name || "Employee";

    // Get branch name entered during employee login.
    const branch =
        employee.branch ||
        employee.branch_name ||
        employee.branchName ||
        "Branch not found";

    // Update employee name in sidebar.
    const sidebarName = document.getElementById("employeeName");

    if (sidebarName) {
        sidebarName.textContent = name;
    }

    // Update employee name in topbar.
    const topName = document.getElementById("topEmployeeName");

    if (topName) {
        topName.textContent = name;
    }

    // Update branch name in topbar.
    const topBranch = document.getElementById("employeeBranch");

    if (topBranch) {
        topBranch.textContent = branch;
    }

    // Update branch name in Branch Information section.
    const branchName = document.getElementById("branchName");

    if (branchName) {
        branchName.textContent = branch;
    }
}


// =============================================
// LOW STOCK TABLE
// =============================================

function renderLowStock(products) {

    const table = document.getElementById("lowStockTable");

    if (!table) return;

    if (!products.length) {
        table.innerHTML = `
            <tr>
                <td colspan="4" class="empty-message">
                    No low stock products found.
                </td>
            </tr>
        `;
        return;
    }

    table.innerHTML = products.map((product) => {

        const quantity = Number(
            product.quantity ?? product.stock_quantity ?? 0
        );

        return `
            <tr>
                <td>${escapeHTML(product.product_code || "-")}</td>

                <td>
                    ${escapeHTML(product.product_name || product.name || "-")}
                </td>

                <td>${quantity}</td>

                <td>
                    <span class="stock-badge">Low Stock</span>
                </td>
            </tr>
        `;

    }).join("");
}


// =============================================
// RECENT SALES TABLE
// =============================================

function renderRecentSales(sales) {

    const table = document.getElementById("recentSalesTable");

    if (!table) return;

    if (!sales.length) {
        table.innerHTML = `
            <tr>
                <td colspan="5" class="empty-message">
                    No transactions found.
                </td>
            </tr>
        `;
        return;
    }

    table.innerHTML = sales.map((sale) => {

        const status = sale.payment_status || sale.status || "Pending";

        return `
            <tr>
                <td>
                    ${escapeHTML(sale.invoice_number || sale.invoice_no || "-")}
                </td>

                <td>
                    ${escapeHTML(sale.customer_name || "-")}
                </td>

                <td>
                    ${formatDate(sale.sale_date)}
                </td>

                <td>
                    ${formatMoney(sale.total_amount)}
                </td>

                <td>
                    <span class="status-badge ${getStatusClass(status)}">
                        ${escapeHTML(status)}
                    </span>
                </td>
            </tr>
        `;

    }).join("");
}
