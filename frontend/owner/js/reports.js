
document.addEventListener("DOMContentLoaded", function () {
    "use strict";

    // =========================================
    // 1. HTML ELEMENTS
    // =========================================

    const branchSelect = document.getElementById("branch");
    const reportTypeSelect = document.getElementById("reportType");
    const fromDate = document.getElementById("fromDate");
    const toDate = document.getElementById("toDate");

    const totalSalesElement = document.getElementById("totalSales");
    const totalCollectionElement = document.getElementById("totalCollection");
    const totalEmiReceivedElement = document.getElementById("totalEmiReceived");
    const totalEmiDueElement = document.getElementById("totalEmiDue");

    const reportTitle = document.getElementById("reportTitle");
    const reportDescription = document.getElementById("reportDescription");

    const tableSearch = document.getElementById("tableSearch");
    const reportTableHead = document.getElementById("reportTableHead");
    const reportTableBody = document.getElementById("reportTableBody");
    const reportTableFoot = document.getElementById("reportTableFoot");
    const recordCount = document.getElementById("recordCount");

    const applyFilterBtn = document.getElementById("applyFilter");
    const resetFilterBtn = document.getElementById("resetFilter");
    const printReportBtn = document.getElementById("printReport");
    const downloadCsvBtn = document.getElementById("downloadCsv");
    const logoutBtn = document.getElementById("logoutBtn");

    let branches = [];
    let reportData = [];
    let reportColumns = [];
    let reportTotals = [];

    // =========================================
    // 2. HELPER FUNCTIONS
    // =========================================

    function formatMoney(amount) {
        return "৳ " + Number(amount || 0).toLocaleString("en-BD", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function formatDate(date) {
        if (!date) return "-";

        const value = String(date).split("T")[0].split(" ")[0];
        const parts = value.split("-");

        if (parts.length !== 3) return value;

        return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }

    function getQueryString(includeDate = true) {
        const params = new URLSearchParams();

        if (branchSelect.value !== "all") {
            params.set("branch", branchSelect.value);
        }

        if (includeDate && fromDate.value) {
            params.set("from", fromDate.value);
        }

        if (includeDate && toDate.value) {
            params.set("to", toDate.value);
        }

        const query = params.toString();

        return query ? "?" + query : "";
    }

    function setTableMessage(message) {
        reportTableHead.innerHTML = "";
        reportTableBody.innerHTML = "";
        reportTableFoot.innerHTML = "";

        const tr = document.createElement("tr");
        const td = document.createElement("td");

        td.colSpan = 15;
        td.textContent = message;

        tr.appendChild(td);
        reportTableBody.appendChild(tr);

        recordCount.textContent = "0 records";
    }

    function checkResponse(response, message) {
        if (!response || response.success === false) {
            throw new Error(response?.message || message);
        }

        return response;
    }

    // =========================================
    // 3. LOAD BRANCHES
    // =========================================

    async function loadBranches() {
        const response = checkResponse(
            await apiRequest("/branches"),
            "Could not load branches."
        );

        branches = response.branches || [];

        branchSelect.innerHTML = "";
        branchSelect.add(new Option("All Branches", "all"));

        branches.forEach(function (branch) {
            if (branch.status === "Active") {
                branchSelect.add(
                    new Option(branch.name, branch.id)
                );
            }
        });
    }

    // =========================================
    // 4. SUMMARY CARDS
    // =========================================

    async function loadSummary() {
        const query = getQueryString();

        const [summaryResponse, dueResponse] = await Promise.all([
            apiRequest("/reports/summary" + query),
            apiRequest("/reports/emi-due" + query)
        ]);

        checkResponse(summaryResponse, "Could not load summary.");
        checkResponse(dueResponse, "Could not load EMI due.");

        const summary = summaryResponse.summary || {};

        totalSalesElement.textContent =
            formatMoney(summary.totalSales);

        totalCollectionElement.textContent =
            formatMoney(summary.totalCollection);

        totalEmiReceivedElement.textContent =
            formatMoney(summary.emiReceived);

        totalEmiDueElement.textContent =
            formatMoney(dueResponse.totalDue);
    }

    // =========================================
    // 5. TABLE RENDERING
    // =========================================

    function renderTable(columns, rows, totals = []) {
        reportData = rows;
        reportColumns = columns;
        reportTotals = totals;

        reportTableHead.innerHTML = "";
        reportTableBody.innerHTML = "";
        reportTableFoot.innerHTML = "";

        const headerRow = document.createElement("tr");

        columns.forEach(function (column) {
            const th = document.createElement("th");
            th.textContent = column.label;
            headerRow.appendChild(th);
        });

        reportTableHead.appendChild(headerRow);

        if (!rows.length) {
            const tr = document.createElement("tr");
            const td = document.createElement("td");

            td.colSpan = columns.length || 1;
            td.textContent = "No records found.";

            tr.appendChild(td);
            reportTableBody.appendChild(tr);

            recordCount.textContent = "0 records";
            return;
        }

        drawTableRows(rows);

        if (totals.length) {
            const footerRow = document.createElement("tr");

            totals.forEach(function (value) {
                const td = document.createElement("td");
                td.textContent = value;
                footerRow.appendChild(td);
            });

            reportTableFoot.appendChild(footerRow);
        }

        updateRecordCount(rows.length);
    }

    function drawTableRows(rows) {
        reportTableBody.innerHTML = "";

        rows.forEach(function (row) {
            const tr = document.createElement("tr");

            reportColumns.forEach(function (column) {
                const td = document.createElement("td");

                let value = row[column.key];

                if (column.money) {
                    value = formatMoney(value);
                } else if (column.date) {
                    value = formatDate(value);
                } else if (
                    value === null ||
                    value === undefined ||
                    value === ""
                ) {
                    value = "-";
                }

                td.textContent = value;
                tr.appendChild(td);
            });

            reportTableBody.appendChild(tr);
        });

        updateRecordCount(rows.length);
    }

    function updateRecordCount(count) {
        recordCount.textContent = count + " records";
    }

    // =========================================
    // 6. BRANCH SUMMARY REPORT
    // =========================================

    async function loadBranchSummary() {
        const selectedBranches = branchSelect.value === "all"
            ? branches.filter(branch => branch.status === "Active")
            : branches.filter(
                branch => String(branch.id) === String(branchSelect.value)
            );

        const results = await Promise.all(
            selectedBranches.map(async function (branch) {
                const params = new URLSearchParams();

                params.set("branch", branch.id);

                if (fromDate.value) {
                    params.set("from", fromDate.value);
                }

                if (toDate.value) {
                    params.set("to", toDate.value);
                }

                const response = checkResponse(
                    await apiRequest(
                        "/reports/summary?" + params.toString()
                    ),
                    "Could not load branch summary."
                );

                const summary = response.summary || {};

                return {
                    branch: branch.name,
                    totalSales: Number(summary.totalSales || 0),
                    cashSales: Number(summary.cashSales || 0),
                    emiSales: Number(summary.emiSales || 0),
                    totalCollection: Number(summary.totalCollection || 0),
                    emiReceived: Number(summary.emiReceived || 0)
                };
            })
        );

        const sum = key => results.reduce(
            (total, item) => total + item[key],
            0
        );

        reportTitle.textContent = "Branch Summary Report";

        reportDescription.textContent =
            "Branch-wise sales and collection summary.";

        renderTable([
            { key: "branch", label: "Branch" },
            { key: "totalSales", label: "Total Sales", money: true },
            { key: "cashSales", label: "Cash Sales", money: true },
            { key: "emiSales", label: "EMI Sales", money: true },
            { key: "totalCollection", label: "Total Collection", money: true },
            { key: "emiReceived", label: "EMI Received", money: true }
        ], results, [
            "GRAND TOTAL",
            formatMoney(sum("totalSales")),
            formatMoney(sum("cashSales")),
            formatMoney(sum("emiSales")),
            formatMoney(sum("totalCollection")),
            formatMoney(sum("emiReceived"))
        ]);
    }

    // =========================================
    // 7. SALES REPORT
    // =========================================

    async function loadSalesReport() {
        const response = checkResponse(
            await apiRequest("/reports/sales" + getQueryString()),
            "Could not load sales report."
        );

        const rows = response.sales || [];

        reportTitle.textContent = "Sales Report";

        reportDescription.textContent =
            "All sales transactions within selected filters.";

        renderTable([
            { key: "invoice_number", label: "Invoice" },
            { key: "sale_date", label: "Date", date: true },
            { key: "branch", label: "Branch" },
            { key: "customer_name", label: "Customer" },
            { key: "customer_phone", label: "Phone" },
            { key: "payment_type", label: "Payment Type" },
            { key: "subtotal", label: "Subtotal", money: true },
            { key: "discount_amount", label: "Discount", money: true },
            { key: "total_amount", label: "Total Amount", money: true },
            { key: "total_paid", label: "Paid", money: true },
            { key: "due_amount", label: "Due", money: true },
            { key: "sold_by_name", label: "Sold By" }
        ], rows);
    }

    // =========================================
    // 8. COLLECTION REPORT
    // =========================================

    async function loadCollectionsReport() {
        const response = checkResponse(
            await apiRequest("/reports/payments" + getQueryString()),
            "Could not load collections report."
        );

        const rows = response.payments || [];

        reportTitle.textContent = "Collections Report";

        reportDescription.textContent =
            "All cash and EMI payment collections.";

        renderTable([
            { key: "invoice_number", label: "Invoice" },
            { key: "payment_date", label: "Payment Date", date: true },
            { key: "customer_name", label: "Customer" },
            { key: "customer_phone", label: "Phone" },
            { key: "branch", label: "Branch" },
            { key: "amount", label: "Amount", money: true },
            { key: "payment_method", label: "Payment Method" },
            { key: "payment_type", label: "Sale Type" },
            { key: "received_by_name", label: "Received By" }
        ], rows);
    }

    // =========================================
    // 9. EMI SALES REPORT
    // =========================================

    async function loadEmiReport() {
        const response = checkResponse(
            await apiRequest("/reports/sales" + getQueryString()),
            "Could not load EMI sales report."
        );

        const rows = (response.sales || []).filter(function (sale) {
            return String(sale.payment_type).toLowerCase() === "emi";
        });

        reportTitle.textContent = "EMI Sales Report";

        reportDescription.textContent =
            "All EMI sales and their payment information.";

        renderTable([
            { key: "invoice_number", label: "Invoice" },
            { key: "sale_date", label: "Date", date: true },
            { key: "customer_name", label: "Customer" },
            { key: "customer_phone", label: "Phone" },
            { key: "branch", label: "Branch" },
            { key: "total_amount", label: "Total Amount", money: true },
            { key: "total_paid", label: "Paid Amount", money: true },
            { key: "due_amount", label: "Due Amount", money: true },
            { key: "status", label: "Status" },
            { key: "sold_by_name", label: "Sold By" }
        ], rows);
    }

    // =========================================
    // 10. EMI DUE REPORT
    // =========================================

    async function loadDueReport() {
        const response = checkResponse(
            await apiRequest("/reports/emi-due" + getQueryString()),
            "Could not load EMI due report."
        );

        const rows = response.installments || [];

        reportTitle.textContent = "EMI Due Report";

        reportDescription.textContent =
            "Customer-wise unpaid EMI installments.";

        renderTable([
            { key: "invoice_number", label: "Invoice" },
            { key: "customer_name", label: "Customer" },
            { key: "customer_phone", label: "Phone" },
            { key: "branch", label: "Branch" },
            { key: "installment_number", label: "Installment No." },
            { key: "original_due_date", label: "Original Due Date", date: true },
            { key: "due_date", label: "Due Date", date: true },
            { key: "amount", label: "Installment Amount", money: true },
            { key: "paid_amount", label: "Paid Amount", money: true },
            { key: "remaining_amount", label: "Remaining Due", money: true },
            { key: "installment_status", label: "Status" }
        ], rows);
    }

    // =========================================
    // 11. STOCK REPORT
    // =========================================

    async function loadStockReport() {
        const response = checkResponse(
            await apiRequest("/reports/stock" + getQueryString(false)),
            "Could not load stock report."
        );

        const rows = response.stock || [];

        reportTitle.textContent = "Stock Report";

        reportDescription.textContent =
            "Branch-wise product inventory and stock value.";

        renderTable([
            { key: "branch", label: "Branch" },
            { key: "product_code", label: "Product Code" },
            { key: "product_name", label: "Product Name" },
            { key: "purchase_price", label: "Purchase Price", money: true },
            { key: "selling_price", label: "Selling Price", money: true },
            { key: "quantity", label: "Quantity" },
            { key: "low_stock_limit", label: "Low Stock Limit" },
            { key: "stockPurchaseValue", label: "Purchase Value", money: true },
            { key: "stockSellingValue", label: "Selling Value", money: true },
            { key: "stockStatus", label: "Stock Status" }
        ], rows);
    }

    // =========================================
    // 12. EMPLOYEE REPORT
    // =========================================

    async function loadEmployeeReport() {
        const response = checkResponse(
            await apiRequest("/employees"),
            "Could not load employee report."
        );

        let rows = response.employees || [];

        if (branchSelect.value !== "all") {
            rows = rows.filter(function (employee) {
                return String(employee.branch_id) ===
                    String(branchSelect.value);
            });
        }

        reportTitle.textContent = "Employee Report";

        reportDescription.textContent =
            "Employee information and branch assignments.";

        renderTable([
            { key: "employee_code", label: "Employee Code" },
            { key: "name", label: "Employee Name" },
            { key: "phone", label: "Phone" },
            { key: "email", label: "Email" },
            { key: "branch_name", label: "Branch" },
            { key: "status", label: "Status" }
        ], rows);
    }

    // =========================================
    // 13. PROFIT & LOSS REPORT
    // PRODUCT-WISE REPORT: ONE ROW PER PRODUCT
    // =========================================

    async function loadProfitLossReport() {
        const response = checkResponse(
            await apiRequest("/reports/profit-loss" + getQueryString()),
            "Could not load Profit & Loss report."
        );

        const summary = response.summary || {};

        // Only product-wise breakdown
        const rows = (response.productBreakdown || []).map(function (item) {
            return {
                product_name: item.product_name,
                product_code: item.product_code,
                quantity: item.quantity,
                totalRevenue: item.totalRevenue,
                completeRevenue: item.completeRevenue,
                purchaseCost: item.purchaseCost,
                grossProfit: item.grossProfit,
                incompleteCostItems: item.incompleteCostItems,
                incompleteCostRevenue: item.incompleteCostRevenue
            };
        });

        reportTitle.textContent = "Profit & Loss Report";

        reportDescription.textContent =
            "Total Sales Revenue: " + formatMoney(summary.totalRevenue) +
            " | Revenue with Known Cost: " + formatMoney(summary.completeRevenue) +
            " | Cost of Goods Sold: " + formatMoney(summary.totalPurchaseCost) +
            " | Gross Profit: " + formatMoney(summary.grossProfit) +
            " | Gross Loss: " + formatMoney(summary.grossLoss) +
            " | Missing Cost Records: " + Number(summary.incompleteCostItems || 0) +
            ". " + (summary.note || "");

        renderTable([
            { key: "product_name", label: "Product Name" },
            { key: "product_code", label: "Product Code" },
            { key: "quantity", label: "Total Quantity Sold" },
            { key: "totalRevenue", label: "Total Sales Revenue", money: true },
            { key: "completeRevenue", label: "Revenue with Known Cost", money: true },
            { key: "purchaseCost", label: "Cost of Goods Sold", money: true },
            { key: "grossProfit", label: "Gross Profit", money: true },
            { key: "incompleteCostItems", label: "Missing Cost Records" },
            { key: "incompleteCostRevenue", label: "Revenue with Missing Cost", money: true }
        ], rows);
    }

    // =========================================
    // 14. LOAD SELECTED REPORT
    // =========================================

    async function loadReport() {
        try {
            if (
                fromDate.value &&
                toDate.value &&
                fromDate.value > toDate.value
            ) {
                alert("From Date cannot be later than To Date.");
                return;
            }

            setTableMessage("Loading report...");

            await loadSummary();

            switch (reportTypeSelect.value) {
                case "summary":
                    await loadBranchSummary();
                    break;

                case "sales":
                    await loadSalesReport();
                    break;

                case "collections":
                    await loadCollectionsReport();
                    break;

                case "emi":
                    await loadEmiReport();
                    break;

                case "due":
                    await loadDueReport();
                    break;

                case "stock":
                    await loadStockReport();
                    break;

                case "employees":
                    await loadEmployeeReport();
                    break;

                case "profit-loss":
                    await loadProfitLossReport();
                    break;

                default:
                    setTableMessage("Please select a report type.");
            }

            tableSearch.value = "";

        } catch (error) {
            console.error("Report Loading Error:", error);

            setTableMessage(
                error.message || "Failed to load report."
            );
        }
    }

    // =========================================
    // 15. SEARCH
    // =========================================

    function filterTable() {
        const searchText = tableSearch.value.toLowerCase().trim();

        const filteredRows = reportData.filter(function (row) {
            return reportColumns.some(function (column) {
                return String(row[column.key] ?? "")
                    .toLowerCase()
                    .includes(searchText);
            });
        });

        drawTableRows(filteredRows);
    }

    // =========================================
    // 16. CSV DOWNLOAD
    // =========================================

    function downloadCSV() {
        if (!reportColumns.length || !reportData.length) {
            alert("No report data available to download.");
            return;
        }

        const headers = reportColumns.map(column => column.label);

        const rows = reportData.map(function (row) {
            return reportColumns.map(function (column) {
                const value = row[column.key];

                if (column.money) return formatMoney(value);
                if (column.date) return formatDate(value);

                return value ?? "-";
            });
        });

        const csvRows = [headers, ...rows];

        if (reportTotals.length) {
            csvRows.push(reportTotals);
        }

        const csvContent = csvRows.map(function (row) {
            return row.map(function (value) {
                return '"' + String(value ?? "").replace(/"/g, '""') + '"';
            }).join(",");
        }).join("\n");

        const blob = new Blob(
            ["\uFEFF" + csvContent],
            { type: "text/csv;charset=utf-8;" }
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;

        link.download =
            "Dhaka-Electric-" + reportTypeSelect.value + "-report.csv";

        document.body.appendChild(link);
        link.click();
        link.remove();

        URL.revokeObjectURL(url);
    }

    // =========================================
    // 17. RESET FILTERS
    // =========================================

    function resetFilters() {
        branchSelect.value = "all";
        reportTypeSelect.value = "summary";
        fromDate.value = "";
        toDate.value = "";
        tableSearch.value = "";

        loadReport();
    }

    // =========================================
    // 18. EVENT LISTENERS
    // =========================================

    applyFilterBtn.addEventListener("click", loadReport);

    resetFilterBtn.addEventListener("click", resetFilters);

    reportTypeSelect.addEventListener("change", loadReport);

    branchSelect.addEventListener("change", loadReport);

    tableSearch.addEventListener("input", filterTable);

    printReportBtn.addEventListener("click", function () {
        window.print();
    });

    downloadCsvBtn.addEventListener("click", downloadCSV);

    logoutBtn.addEventListener("click", function () {
        localStorage.removeItem("token");
        window.location.href = "../../index.html";
    });

    // =========================================
    // 19. INITIALIZE
    // =========================================

    async function initialize() {
        try {
            await loadBranches();
            await loadReport();

        } catch (error) {
            console.error("Initialization Error:", error);

            setTableMessage(
                error.message || "Unable to initialize reports."
            );
        }
    }

    initialize();

});
