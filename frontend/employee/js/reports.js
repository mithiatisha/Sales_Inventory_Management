
/* ============================================================
   EMPLOYEE REPORTS

   This file controls:
   1. Employee login session
   2. Employee name, role and assigned branch
   3. Sidebar and logout
   4. Summary cards
   5. Sales report
   6. Payment report
   7. EMI due report
   8. Daily transactions
   9. Stock report
   10. Employee performance
   11. Profit and Loss report
   12. Date filter, search and print

   IMPORTANT:
   Employee can only see reports of their assigned branch.
   Backend verifies branch access using JWT.
============================================================ */

document.addEventListener("DOMContentLoaded", function () {

    "use strict";

    // =========================================
    // 1. COMMON ELEMENTS
    // =========================================

    const $ = (id) => document.getElementById(id);

    const elements = {
        sidebar: $("sidebar"),
        menuToggle: $("menuToggle"),

        employeeName: $("topEmployeeName"),
        employeeRole: $("employeeRole"),
        branchName: $("branchName"),

        startDate: $("startDate"),
        endDate: $("endDate"),

        refreshBtn: $("refreshBtn"),
        applyFilterBtn: $("applyFilterBtn"),

        totalSales: $("totalSales"),
        totalReceived: $("totalReceived"),
        totalDue: $("totalDue"),
        emiOutstanding: $("emiOutstanding"),

        reportTabs: $("reportTabs"),
        tableSearch: $("tableSearch"),

        printBtn: $("printBtn"),

        reportLoading: $("reportLoading"),
        reportError: $("reportError"),

        reportTable: $("reportTable"),
        reportTableHead: $("reportTableHead"),
        reportTableBody: $("reportTableBody"),

        recordCount: $("recordCount")
    };


    // =========================================
    // 2. APPLICATION STATE
    // =========================================

    let employeeSession = null;

    // Currently selected report.
    let currentReport = "sales";

    // Currently displayed rows.
    let currentRows = [];

    // Original rows before searching.
    let originalRows = [];

    // Store report data.
    let allSales = [];
    let allPayments = [];
    let allInstallments = [];
    let allStock = [];

    // Prevent older report requests from replacing newer results.
    let reportRequestNumber = 0;


    // =========================================
    // 3. HELPER FUNCTIONS
    // =========================================

    // Format currency in Bangladeshi Taka.
    function money(amount) {

        return "৳" + Number(amount || 0).toLocaleString("en-BD", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });

    }


    // Safely convert a value into number.
    function number(value) {

        return Number(value || 0);

    }


    // Escape HTML to prevent unwanted HTML injection.
    function escapeHTML(value) {

        return String(value ?? "").replace(/[&<>"']/g, function (char) {

            const characters = {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            };

            return characters[char];

        });

    }


    // Format date for table display.
    function formatDate(value) {

        if (!value) return "-";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return String(value).split("T")[0];
        }

        return date.toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });

    }


    // Get today's date in YYYY-MM-DD format.
    function getToday() {

        const date = new Date();

        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");

        return `${year}-${month}-${day}`;

    }


    // Show or hide loading message.
    function showLoading(show) {

        if (!elements.reportLoading) return;

        elements.reportLoading.classList.toggle("hidden", !show);

    }


    // Show or hide error message.
    function showError(message) {

        if (!elements.reportError) return;

        elements.reportError.textContent = message || "";

        elements.reportError.classList.toggle("hidden", !message);

    }


    // =========================================
    // 4. EMPLOYEE SESSION
    // =========================================

    function getEmployeeSession() {

        const token = localStorage.getItem("token");

        const savedSession = localStorage.getItem("de_furniture_session");

        // Login token and session must exist.
        if (!token || !savedSession) {
            return null;
        }

        try {

            const session = JSON.parse(savedSession);

            const employee =
                session.employee ||
                session.user ||
                session.session ||
                session;

            const role = String(
                employee.role ||
                session.role ||
                ""
            ).toLowerCase();

            // Only Employee can access this page.
            if (role !== "employee") {
                return null;
            }

            return {
                ...employee,
                token: token
            };

        } catch (error) {

            console.error("Session Error:", error);

            return null;

        }

    }


    // =========================================
    // 5. EMPLOYEE INFORMATION
    // =========================================

    function updateEmployeeInfo() {

        if (!employeeSession) return;

        const name =
            employeeSession.name ||
            employeeSession.employee_name ||
            employeeSession.full_name ||
            "Employee";

        const branch =
            employeeSession.branch_name ||
            employeeSession.branch?.name ||
            employeeSession.branch ||
            "Assigned Branch";

        if (elements.employeeName) {
            elements.employeeName.textContent = name;
        }

        if (elements.employeeRole) {
            elements.employeeRole.textContent = "Employee";
        }

        if (elements.branchName) {

            elements.branchName.textContent =
                typeof branch === "object"
                    ? branch.name || "Assigned Branch"
                    : branch;

        }

    }


    // =========================================
    // 6. API REQUEST
    // Uses apiRequest() from shared api.js
    // =========================================

    async function apiGet(endpoint) {

        try {

            // Check whether shared api.js loaded successfully.
            if (typeof apiRequest !== "function") {

                throw new Error(
                    "API connection function not found. Check api.js script path."
                );

            }

            // Use the common API request function.
            const response = await apiRequest(endpoint);

            // Check API response.
            if (!response || response.success === false) {

                throw new Error(
                    response?.message || "Failed to load report."
                );

            }

            return response;

        } catch (error) {

            console.error("Report API Error:", endpoint, error);

            throw error;

        }

    }


    // =========================================
    // 7. DATE FILTER
    // =========================================

    function setDefaultDates() {

        const today = getToday();

        const date = new Date();

        const firstDay = new Date(
            date.getFullYear(),
            date.getMonth(),
            1
        );

        const startDate =
            firstDay.getFullYear() +
            "-" +
            String(firstDay.getMonth() + 1).padStart(2, "0") +
            "-" +
            String(firstDay.getDate()).padStart(2, "0");

        if (elements.startDate) {
            elements.startDate.value = startDate;
        }

        if (elements.endDate) {
            elements.endDate.value = today;
        }

    }


    // Create date query string.
    function getDateQuery() {

        const from = elements.startDate?.value || "";
        const to = elements.endDate?.value || "";

        const params = new URLSearchParams();

        if (from) params.append("from", from);

        if (to) params.append("to", to);

        return params.toString();

    }


    // Add query parameters to API endpoint.
    function addQuery(endpoint, query) {

        return query
            ? `${endpoint}?${query}`
            : endpoint;

    }


    // =========================================
    // 8. SUMMARY CARDS
    // =========================================

    async function loadSummary() {

        const query = getDateQuery();

        // Load sales summary.
        const summaryData = await apiGet(
            addQuery("/reports/summary", query)
        );

        const summary = summaryData.summary || {};

        const totalSales = number(summary.totalSales);

        const totalReceived = number(summary.totalCollection);

        const totalDue = Math.max(
            0,
            totalSales - totalReceived
        );

        // Load EMI outstanding separately.
        const emiData = await apiGet(
            addQuery("/reports/emi-due", query)
        );

        const outstanding = number(emiData.totalDue);

        // Update summary cards.
        if (elements.totalSales) {
            elements.totalSales.textContent = money(totalSales);
        }

        if (elements.totalReceived) {
            elements.totalReceived.textContent = money(totalReceived);
        }

        if (elements.totalDue) {
            elements.totalDue.textContent = money(totalDue);
        }

        if (elements.emiOutstanding) {
            elements.emiOutstanding.textContent = money(outstanding);
        }

        allInstallments = emiData.installments || [];

    }


    // =========================================
    // 9. LOAD SALES
    // =========================================

    async function loadSales() {

        const query = getDateQuery();

        const data = await apiGet(
            addQuery("/reports/sales", query)
        );

        allSales = data.sales || [];

        return allSales;

    }


    // =========================================
    // 10. LOAD PAYMENTS
    // =========================================

    async function loadPayments() {

        const query = getDateQuery();

        const data = await apiGet(
            addQuery("/reports/payments", query)
        );

        allPayments = data.payments || [];

        return allPayments;

    }


    // =========================================
    // 11. LOAD EMI DUE
    // =========================================

    async function loadEMI() {

        const query = getDateQuery();

        const data = await apiGet(
            addQuery("/reports/emi-due", query)
        );

        allInstallments = data.installments || [];

        return allInstallments;

    }


    // =========================================
    // 12. LOAD DAILY TRANSACTIONS
    // =========================================

    async function loadDailyTransactions() {

        // Backend requires one date for this API.
        // Selected end date is used.
        const date =
            elements.endDate?.value || getToday();

        const params = new URLSearchParams();

        params.append("date", date);

        const data = await apiGet(
            `/reports/daily-transactions?${params.toString()}`
        );

        // Convert sales into daily transaction rows.
        const sales = (data.salesTransactions || []).map(item => ({

            ...item,

            transaction_type: "Sale",

            payment_type: item.payment_type || "-",

            amount: item.total_amount,

            transaction_date: item.sale_date,

            status: "Sale"

        }));

        // Convert payments into daily transaction rows.
        const payments = (data.paymentTransactions || []).map(item => ({

            ...item,

            transaction_type: "Payment",

            payment_type: item.payment_method || "Cash",

            amount: item.amount,

            transaction_date: item.payment_date,

            status: "Received"

        }));

        // Combine and sort transactions.
        return [...sales, ...payments].sort((a, b) => {

            return new Date(b.transaction_date) -
                new Date(a.transaction_date);

        });

    }


    // =========================================
    // 13. LOAD STOCK
    // =========================================

    async function loadStock() {

        const data = await apiGet("/reports/stock");

        allStock = data.stock || [];

        return allStock;

    }


    // =========================================
    // 15. PROFIT AND LOSS
    // =========================================

    async function loadProfit() {

        const query = getDateQuery();

        const data = await apiGet(
            addQuery("/reports/profit-loss", query)
        );

        /*
          Backend response:
          summary
          productBreakdown
          branchBreakdown
          dailyBreakdown

          Employee report shows product breakdown.
        */

        return data.productBreakdown || [];

    }


    // =========================================
    // 16. REPORT COLUMN SETTINGS
    // =========================================

    const reportColumns = {

        sales: [

            ["invoice_number", "Invoice"],

            ["customer_name", "Customer"],

            ["customer_phone", "Phone"],

            ["product_name", "Products"],

            ["sale_date", "Sale Date", "date"],

            ["payment_type", "Payment Type"],

            ["total_amount", "Total Amount", "money"],

            ["total_paid", "Received", "money"],

            ["due_amount", "Due", "money"],

            ["status", "Status"]

        ],

        payments: [

            ["invoice_number", "Invoice"],

            ["customer_name", "Customer"],

            ["customer_phone", "Phone"],

            ["payment_date", "Payment Date", "date"],

            ["payment_method", "Method"],

            ["payment_type", "Sale Type"],

            ["amount", "Received Amount", "money"],

            ["received_by_name", "Received By"]

        ],

        emi: [

            ["invoice_number", "Invoice"],

            ["customer_name", "Customer"],

            ["customer_phone", "Phone"],

            ["installment_number", "Installment"],

            ["due_date", "Due Date", "date"],

            ["amount", "Installment Amount", "money"],

            ["paid_amount", "Paid", "money"],

            ["remaining_amount", "Remaining", "money"],

            ["installment_status", "Status"]

        ],

        daily: [

            ["transaction_type", "Transaction"],

            ["invoice_number", "Invoice"],

            ["customer_name", "Customer"],

            ["transaction_date", "Date", "date"],

            ["payment_type", "Payment Type"],

            ["amount", "Amount", "money"],

            ["status", "Status"]

        ],

        stock: [

            ["product_code", "Product Code"],

            ["product_name", "Product"],

            ["category_id", "Category"],

            ["quantity", "Quantity"],

            ["low_stock_limit", "Low Stock Limit"],

            ["purchase_price", "Purchase Price", "money"],

            ["selling_price", "Selling Price", "money"],

            ["stockStatus", "Stock Status"]

        ],

        employees: [

            ["employee_name", "Employee"],

            ["total_sales", "Total Sales"],

            ["total_amount", "Total Sales Amount", "money"],

            ["total_received", "Received", "money"],

            ["total_due", "Due", "money"]

        ],

        profit: [

            ["product_code", "Product Code"],

            ["product_name", "Product"],

            ["quantity", "Quantity Sold"],

            ["totalRevenue", "Total Revenue", "money"],

            ["completeRevenue", "Known Cost Revenue", "money"],

            ["purchaseCost", "Purchase Cost", "money"],

            ["grossProfit", "Gross Profit", "money"],

            ["incompleteCostRevenue", "Incomplete Cost Revenue", "money"]

        ]

    };


    // =========================================
    // 17. GET REPORT DATA
    // =========================================

    async function getReportData(report) {

        switch (report) {

            case "sales":
                return await loadSales();

            case "payments":
                return await loadPayments();

            case "emi":
                return await loadEMI();

            case "daily":
                return await loadDailyTransactions();

            case "stock":
                return await loadStock();

            case "employees":
                return await loadEmployeePerformance();

            case "profit":
                return await loadProfit();

            default:
                return [];

        }

    }


    // =========================================
    // 18. RENDER TABLE HEADER
    // =========================================

    function renderTableHeader(report) {

        if (!elements.reportTableHead) return;

        const columns = reportColumns[report] || [];

        elements.reportTableHead.innerHTML = `

            <tr>

                ${columns.map(column => `

                    <th>${escapeHTML(column[1])}</th>

                `).join("")}

            </tr>

        `;

    }


    // =========================================
    // 19. FORMAT TABLE CELL
    // =========================================

    function formatCell(row, column) {

        const key = column[0];

        const type = column[2];

        let value = row[key];

        if (value === null || value === undefined || value === "") {
            return "-";
        }

        if (type === "money") {
            return money(value);
        }

        if (type === "date") {
            return escapeHTML(formatDate(value));
        }

        return escapeHTML(value);

    }


    // =========================================
    // 20. RENDER REPORT TABLE
    // =========================================

    function renderReport(rows, report) {

        if (!elements.reportTableBody) return;

        const columns = reportColumns[report] || [];

        // Keep original data separately for search.
        originalRows = [...rows];

        currentRows = [...rows];

        renderTableHeader(report);

        renderReportTableOnly(rows, report);

    }


    // =========================================
    // 21. RENDER TABLE DATA ONLY
    // =========================================

    function renderReportTableOnly(rows, report) {

        if (!elements.reportTableBody) return;

        const columns = reportColumns[report] || [];

        // No data found.
        if (!rows.length) {

            elements.reportTableBody.innerHTML = `

                <tr>

                    <td colspan="${columns.length || 1}"
                        class="text-center">

                        No report data found.

                    </td>

                </tr>

            `;

            if (elements.recordCount) {
                elements.recordCount.textContent = "0 records";
            }

            return;

        }

        // Generate table rows.
        elements.reportTableBody.innerHTML = rows.map(row => {

            return `

                <tr>

                    ${columns.map(column => `

                        <td>${formatCell(row, column)}</td>

                    `).join("")}

                </tr>

            `;

        }).join("");

        if (elements.recordCount) {

            elements.recordCount.textContent =
                `${rows.length} records`;

        }

    }


    // =========================================
    // 22. LOAD SELECTED REPORT
    // =========================================

    async function loadReport(report) {

        currentReport = report;

        // Unique request number.
        const requestNumber = ++reportRequestNumber;

        showLoading(true);

        showError("");

        if (elements.reportTableBody) {
            elements.reportTableBody.innerHTML = "";
        }

        try {

            const rows = await getReportData(report);

            // Ignore old requests.
            if (requestNumber !== reportRequestNumber) {
                return;
            }

            renderReport(rows, report);

        } catch (error) {

            console.error("Report Loading Error:", error);

            // Ignore old request errors.
            if (requestNumber !== reportRequestNumber) {
                return;
            }

            showError(error.message);

            if (elements.reportTableBody) {

                const columns = reportColumns[report] || [];

                elements.reportTableBody.innerHTML = `

                    <tr>

                        <td colspan="${columns.length || 1}"
                            class="text-center">

                            Failed to load report.

                        </td>

                    </tr>

                `;

            }

            if (elements.recordCount) {
                elements.recordCount.textContent = "0 records";
            }

        } finally {

            // Only latest request can hide loading.
            if (requestNumber === reportRequestNumber) {
                showLoading(false);
            }

        }

    }


    // =========================================
    // 23. SEARCH REPORT
    // =========================================

    function searchReport() {

        const searchText = (

            elements.tableSearch?.value || ""

        ).toLowerCase().trim();

        // Restore all original rows when search is empty.
        if (!searchText) {

            currentRows = [...originalRows];

            renderReportTableOnly(currentRows, currentReport);

            return;

        }

        // Filter original data, not previously filtered data.
        const filteredRows = originalRows.filter(row => {

            return Object.values(row).some(value => {

                return String(value ?? "")
                    .toLowerCase()
                    .includes(searchText);

            });

        });

        currentRows = filteredRows;

        renderReportTableOnly(filteredRows, currentReport);

    }


    // =========================================
    // 24. REPORT TABS
    // =========================================

    function setupReportTabs() {

        if (!elements.reportTabs) return;

        elements.reportTabs.addEventListener("click", function (event) {

            const tab = event.target.closest("[data-report]");

            if (!tab) return;

            const report = tab.dataset.report;

            if (!reportColumns[report]) return;

            // Change active tab.
            elements.reportTabs
                .querySelectorAll("[data-report]")
                .forEach(item => {

                    item.classList.remove("active");

                });

            tab.classList.add("active");

            // Clear search when changing report.
            if (elements.tableSearch) {
                elements.tableSearch.value = "";
            }

            loadReport(report);

        });

    }


    // =========================================
    // 25. FILTER EVENTS
    // =========================================

    function setupFilterEvents() {

        // Apply date filter.
        if (elements.applyFilterBtn) {

            elements.applyFilterBtn.addEventListener("click", async function () {

                await refreshReports();

            });

        }

        // Refresh button.
        if (elements.refreshBtn) {

            elements.refreshBtn.addEventListener("click", async function () {

                setDefaultDates();

                if (elements.tableSearch) {
                    elements.tableSearch.value = "";
                }

                await refreshReports();

            });

        }

        // Search input.
        if (elements.tableSearch) {

            elements.tableSearch.addEventListener("input", searchReport);

        }

    }


    // =========================================
    // 26. REFRESH ALL REPORT DATA
    // =========================================

    async function refreshReports() {

        const from = elements.startDate?.value;

        const to = elements.endDate?.value;

        // Validate date range.
        if (from && to && from > to) {

            showError("Start date cannot be after end date.");

            return;

        }

        showError("");

        showLoading(true);

        const requestNumber = ++reportRequestNumber;

        try {

            // Load summary cards.
            await loadSummary();

            // Load selected report.
            const rows = await getReportData(currentReport);

            // Ignore old requests.
            if (requestNumber !== reportRequestNumber) {
                return;
            }

            renderReport(rows, currentReport);

        } catch (error) {

            console.error("Refresh Error:", error);

            if (requestNumber === reportRequestNumber) {

                showError(error.message);

            }

        } finally {

            if (requestNumber === reportRequestNumber) {

                showLoading(false);

            }

        }

    }


    // =========================================
    // 27. PRINT REPORT
    // =========================================

    function setupPrint() {

        if (!elements.printBtn) return;

        elements.printBtn.addEventListener("click", function () {

            window.print();

        });

    }


    // =========================================
    // 28. SIDEBAR
    // =========================================

    function setupSidebar() {

        if (!elements.menuToggle || !elements.sidebar) return;

        // Open and close sidebar.
        elements.menuToggle.addEventListener("click", function () {

            elements.sidebar.classList.toggle("show");

        });

        // Close sidebar when clicking outside on mobile.
        document.addEventListener("click", function (event) {

            const clickedInsideSidebar =
                elements.sidebar.contains(event.target);

            const clickedMenu =
                elements.menuToggle.contains(event.target);

            if (
                window.innerWidth <= 768 &&
                !clickedInsideSidebar &&
                !clickedMenu
            ) {

                elements.sidebar.classList.remove("show");

            }

        });

    }


    // =========================================
    // 29. LOGOUT
    // =========================================

    function setupLogout() {

        const logoutBtn = $("logoutBtn");

        if (!logoutBtn) return;

        logoutBtn.addEventListener("click", function (event) {

            event.preventDefault();

            // Remove employee login information.
            localStorage.removeItem("token");

            localStorage.removeItem("de_furniture_session");

            // Return to employee login page.
            window.location.href = "../login.html";

        });

    }


    // =========================================
    // 30. INITIALIZE REPORT PAGE
    // =========================================

    async function initializeReports() {

        // Check employee login.
        employeeSession = getEmployeeSession();

        if (!employeeSession) {

            window.location.href = "../login.html";

            return;

        }

        // Display employee information.
        updateEmployeeInfo();

        // Set current month date range.
        setDefaultDates();

        // Setup page events.
        setupSidebar();

        setupLogout();

        setupReportTabs();

        setupFilterEvents();

        setupPrint();


        // -------------------------------------
        // Load summary independently.
        // If summary fails, still try loading
        // the selected report.
        // -------------------------------------

        showLoading(true);

        let summaryError = "";

        try {

            await loadSummary();

        } catch (error) {

            console.error("Summary Loading Error:", error);

            summaryError = error.message;

        }


        // -------------------------------------
        // Load default Sales report.
        // -------------------------------------

        await loadReport("sales");


        // Show summary error if summary failed.
        if (summaryError) {

            showError(
                "Summary could not load: " + summaryError
            );

        }

    }


    // =========================================
    // 31. START APPLICATION
    // =========================================

    initializeReports();

});
