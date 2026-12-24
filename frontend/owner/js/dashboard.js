
/* OWNER DASHBOARD */

const API_BASE_URL = "http://localhost:5000/api";

document.addEventListener("DOMContentLoaded", initializeDashboard);


// 1. SESSION

function initializeDashboard() {
    let session;

    try {
        session = JSON.parse(localStorage.getItem("de_furniture_session"));
    } catch {
        session = null;
    }

    const token = localStorage.getItem("token");

    if (!session || !token || session.role !== "Owner" || !session.owner) {
        redirectToLogin();
        return;
    }

    displayUserInformation(session.owner);
    setupLogout();
    loadDashboardData();
}


// 2. LOGIN REDIRECT

function redirectToLogin() {
    localStorage.removeItem("de_furniture_session");
    localStorage.removeItem("token");
    window.location.replace("../../index.html");
}


// 3. OWNER INFORMATION

function displayUserInformation(user) {
    const name = user.name || "Owner";

    const nameElement = document.getElementById("dashboardOwnerName");
    const roleElement = document.getElementById("dashboardOwnerRole");
    const avatarElement = document.getElementById("dashboardOwnerAvatar");

    if (nameElement) nameElement.textContent = name;

    if (roleElement) {
        roleElement.textContent = user.role || "Owner";
    }

    if (avatarElement) {
        avatarElement.textContent = name.charAt(0).toUpperCase();
    }
}


// 4. LOGOUT

function setupLogout() {
    const button = document.getElementById("logoutBtn");

    if (!button) return;

    button.addEventListener("click", () => {
        if (confirm("Are you sure you want to logout?")) {
            redirectToLogin();
        }
    });
}


// 5. API REQUEST

async function apiRequest(endpoint) {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        headers: {
            Authorization: `Bearer ${localStorage.getItem("token")}`
        }
    });

    if (response.status === 401 || response.status === 403) {
        redirectToLogin();
        throw new Error("Session expired. Please login again.");
    }

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to load dashboard data.");
    }

    return result;
}


// 6. FORMAT AND SAFETY

function money(amount) {
    return "৳ " + (Number(amount) || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}


// 7. LOAD DASHBOARD

async function loadDashboardData() {
    try {
        showLoadingMessages();

        const result = await apiRequest("/reports/dashboard");
        const data = result.dashboard;

        if (!data) throw new Error("Dashboard data not received.");

        updateSummaryCards(data);
        updateEMIOverview(data);
        renderBranchSales(result.branchSales || []);
        renderRecentTransactions(result.recentSales || []);
        renderStockOverview(result.lowStock || []);
        renderAlerts(result.lowStock || []);

    } catch (error) {
        console.error("Dashboard error:", error);
        showDashboardError(error.message);
    }
}


// 8. LOADING

function showLoadingMessages() {
    const sections = {
        branchSalesContainer: "Loading branch sales...",
        recentTransactionsContainer: "Loading transactions...",
        stockOverviewContainer: "Loading stock information..."
    };

    Object.entries(sections).forEach(([id, message]) => {
        const element = document.getElementById(id);
        if (element) element.innerHTML = `<p>${message}</p>`;
    });
}


// 9. SUMMARY CARDS

function updateSummaryCards(data) {
    const set = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };

    set("totalSales", money(data.totalSales));
    set("totalProducts", Number(data.totalProducts) || 0);
    set("totalEmployees", Number(data.totalEmployees) || 0);
    set("totalSalesCount", `${Number(data.totalSalesCount) || 0} sales recorded`);
    set("pendingApprovals", "—");
}


// 10. EMI OVERVIEW

function updateEMIOverview(data) {
    const set = (id, value) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    };

    set("emiOutstanding", money(data.emiOutstanding));
    set("emiReceived", money(data.emiReceived));
    set("pendingInstallments", Number(data.pendingInstallments) || 0);
    set("upcomingInstallments", "—");
}


// 11. BRANCH SALES

function renderBranchSales(branches) {
    const container = document.getElementById("branchSalesContainer");
    if (!container) return;

    if (!branches.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-code-branch"></i>
                <h3>No Branch Sales Yet</h3>
                <p>Branch sales information will appear here.</p>
            </div>`;
        return;
    }

    container.innerHTML = branches.map(branch => `
        <div class="branch-card">
            <h3><i class="fa-solid fa-code-branch"></i>
                ${escapeHTML(branch.branch || "Branch")}
            </h3>
            <h2>${money(branch.totalSales)}</h2>
            <p>Total Sales</p>
            <div class="branch-details">
                <span>Number of Sales</span>
                <strong>${Number(branch.salesCount) || 0}</strong>
            </div>
        </div>
    `).join("");
}


// 12. RECENT TRANSACTIONS

function renderRecentTransactions(sales) {
    const container = document.getElementById("recentTransactionsContainer");
    if (!container) return;

    if (!sales.length) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-receipt"></i>
                <h3>No Transactions Yet</h3>
                <p>Sales records will appear here.</p>
            </div>`;
        return;
    }

    container.innerHTML = `
        <div style="overflow-x:auto;margin-top:10px;">
            <table style="width:100%;border-collapse:collapse;background:#fff;">
                <thead>
                    <tr style="background:#f4f7fb;text-align:left;">
                        <th style="padding:12px 16px;">Invoice ID</th>
                        <th style="padding:12px 16px;">Customer</th>
                        <th style="padding:12px 16px;">Branch</th>
                        <th style="padding:12px 16px;">Mode</th>
                        <th style="padding:12px 16px;text-align:right;">Total</th>
                    </tr>
                </thead>
                <tbody>
                    ${sales.slice(0, 5).map(sale => `
                        <tr style="border-top:1px solid #e9edf2;">
                            <td style="padding:12px 16px;">
                                <b>${escapeHTML(sale.invoice_number || sale.id)}</b>
                            </td>
                            <td style="padding:12px 16px;">
                                ${escapeHTML(sale.customer_name || "Customer")}
                            </td>
                            <td style="padding:12px 16px;">
                                ${escapeHTML(sale.branch || "N/A")}
                            </td>
                            <td style="padding:12px 16px;">
                                ${escapeHTML(sale.payment_type || "N/A")}
                            </td>
                            <td style="padding:12px 16px;text-align:right;">
                                <b>${money(sale.total_amount)}</b>
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>`;
}


// 13. STOCK OVERVIEW

function renderStockOverview(products) {
    const container = document.getElementById("stockOverviewContainer");
    if (!container) return;

    if (!products.length) {
        container.innerHTML = `
            <div class="stock-empty">
                <i class="fa-solid fa-circle-check"></i>
                <h3>No Low Stock Products</h3>
                <p>No products are below their stock limit.</p>
            </div>`;
        return;
    }

    container.innerHTML = `
        <div style="padding:10px 0;">
            <h3 style="margin-bottom:12px;">Low Stock Products (${products.length})</h3>

            ${products.map(product => `
                <div style="display:flex;justify-content:space-between;align-items:center;
                    gap:10px;padding:12px;margin-bottom:8px;background:#fff5f5;
                    border-radius:8px;border-left:4px solid #dc3545;">
                    <div>
                        <strong>${escapeHTML(product.product_name)}</strong>
                        <p style="font-size:12px;color:#777;margin-top:4px;">
                            ${escapeHTML(product.product_code)} |
                            ${escapeHTML(product.branch)}
                        </p>
                    </div>
                    <strong style="color:#dc3545;">
                        ${Number(product.quantity) || 0} left
                    </strong>
                </div>
            `).join("")}
        </div>`;
}


// 14. ALERTS

function renderAlerts(products) {
    const container = document.getElementById("alertsContainer");
    if (!container) return;

    container.innerHTML = products.length
        ? `<div style="padding:15px;background:#fff5f5;border-radius:10px;color:#b02a37;">
            <h3><i class="fa-solid fa-triangle-exclamation"></i> Low Stock Alert</h3>
            <p style="margin-top:8px;">${products.length} product(s) have reached or gone below their stock limit.</p>
           </div>`
        : `<div class="alert-empty">
            <i class="fa-regular fa-bell-slash"></i>
            <h3>No New Alerts</h3>
            <p>You're all caught up!</p>
           </div>`;
}


// 15. ERROR

function showDashboardError(message) {
    [
        "branchSalesContainer",
        "recentTransactionsContainer",
        "stockOverviewContainer"
    ].forEach(id => {
        const element = document.getElementById(id);

        if (element) {
            element.innerHTML = `
                <div class="empty-state">
                    <i class="fa-solid fa-circle-exclamation"></i>
                    <h3>Unable to Load Data</h3>
                    <p>${escapeHTML(message)}</p>
                </div>`;
        }
    });
}
