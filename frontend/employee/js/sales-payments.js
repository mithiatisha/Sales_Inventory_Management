/* ============================================================
   EMPLOYEE SALES & PAYMENTS

   This file controls:
   1. Employee login session validation
   2. Employee name, role and assigned branch
   3. Mobile sidebar toggle
   4. Logout
   5. Sales and payment information
   6. Summary cards
   7. Transaction filtering and searching
   8. Transaction details modal
   9. EMI installment collection
   10. Toast notifications

   IMPORTANT:
   Employee branch access must be enforced by the backend
   using the authenticated employee's JWT branch_id.
============================================================ */

document.addEventListener("DOMContentLoaded", () => {
    initializeSalesPayments();
});


// ============================================================
// COMMON VARIABLES
// ============================================================

const $ = (id) => document.getElementById(id);

let sales = [];
let payments = [];
let transactions = [];

let activeFilter = "All";

let selectedEmiSale = null;
let selectedEmiInstallment = null;
let emiInstallments = [];

let employeeSession = null;
let employeeInfo = null;


// ============================================================
// COMMON HELPER FUNCTIONS
// ============================================================

// Convert an amount into Bangladeshi Taka format.
function money(amount) {
    return "৳" + Number(amount || 0).toLocaleString("en-BD", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}


// Escape special HTML characters before displaying database values.
function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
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


// Get the amount already paid for a sale.
function getPaidAmount(sale) {
    return Number(
        sale.paid_amount ??
        sale.total_paid ??
        sale.amount_paid ??
        0
    );
}


// Calculate the remaining due amount.
function getDueAmount(sale) {
    const total = Number(sale.total_amount || 0);

    const due = sale.due_amount !== undefined &&
        sale.due_amount !== null
        ? Number(sale.due_amount)
        : total - getPaidAmount(sale);

    return Math.max(0, due);
}


// ============================================================
// GET PRODUCT NAME
// ============================================================

// Find product names from sale or payment transaction.
//
// Sale transaction:
//     Uses product_name from /reports/sales.
//
// Payment transaction:
//     Uses sale_id to find the related sale.
//
// Fallback:
//     Checks items and products arrays if available.
function getProductName(transaction) {

    // First check direct product_name.
    if (
        transaction.product_name &&
        String(transaction.product_name).trim() !== ""
    ) {
        return transaction.product_name;
    }

    // Find the related sale ID.
    const saleId = Number(
        transaction.sale_id ||
        transaction.saleId ||
        transaction.id
    );

    // Find the original sale.
    const relatedSale = sales.find(
        sale => Number(sale.id) === saleId
    );

    // Use product_name from the related sale.
    if (
        relatedSale?.product_name &&
        String(relatedSale.product_name).trim() !== ""
    ) {
        return relatedSale.product_name;
    }

    // Check product arrays from transaction.
    const transactionItems =
        transaction.items ||
        transaction.products ||
        [];

    // Check product arrays from related sale.
    const saleItems =
        relatedSale?.items ||
        relatedSale?.products ||
        [];

    const items = transactionItems.length
        ? transactionItems
        : saleItems;

    if (Array.isArray(items) && items.length > 0) {

        const productNames = items.map(item => {

            if (typeof item === "string") {
                return item;
            }

            return (
                item.product_name ||
                item.name ||
                item.product ||
                ""
            );

        }).filter(Boolean);

        if (productNames.length > 0) {
            return [...new Set(productNames)].join(", ");
        }
    }

    return "-";
}


// Show a notification message.
function showToast(message, type = "success") {

    const toast = $("salesToast");

    if (!toast) {
        alert(message);
        return;
    }

    toast.textContent = message;
    toast.className = `sales-toast show ${type}`;

    clearTimeout(toast.hideTimer);

    toast.hideTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}


// Get payment or sale status.
function getSaleStatus(sale) {

    const due = getDueAmount(sale);

    if (due <= 0) {
        return "Completed";
    }

    if (getPaidAmount(sale) > 0) {
        return "Partial";
    }

    return sale.payment_status || sale.status || "Pending";
}


// Return CSS class based on transaction status.
function getStatusClass(status) {

    const value = String(status || "").toLowerCase();

    if (
        value === "paid" ||
        value === "completed"
    ) {
        return "status-paid";
    }

    if (
        value === "pending" ||
        value === "overdue"
    ) {
        return "status-pending";
    }

    if (value === "partial") {
        return "status-partial";
    }

    return "status-other";
}


// ============================================================
// EMPLOYEE SESSION
// ============================================================

// Read the employee login session saved during login.
function getEmployeeSession() {

    const token = localStorage.getItem("token");

    let session = null;

    try {
        session = JSON.parse(
            localStorage.getItem("de_furniture_session") || "null"
        );
    } catch (error) {
        console.error("Invalid employee session:", error);
    }

    // Only authenticated employees can access this page.
    if (
        !token ||
        !session ||
        session.role !== "Employee" ||
        !session.employee
    ) {
        window.location.href = "../../index.html";
        return null;
    }

    employeeSession = session;
    employeeInfo = session.employee;

    return employeeInfo;
}


// ============================================================
// EMPLOYEE NAME, ROLE AND BRANCH
// ============================================================

function updateEmployeeInfo(employee) {

    if (!employee) return;

    const name = employee.name || "Employee";
    const role = "Employee";

    const branch =
        employee.branch ||
        employee.branch_name ||
        employee.branchName ||
        employee.branch_name_display ||
        "My Assigned Branch";

    if ($("topEmployeeName")) {
        $("topEmployeeName").textContent = name;
    }

    if ($("employeeRole")) {
        $("employeeRole").textContent = role;
    }

    if ($("employeeName")) {
        $("employeeName").textContent = name;
    }

    if ($("employeeBranchName")) {
        $("employeeBranchName").textContent = branch;
    }
}


// Update branch label using transaction data if available.
function updateEmployeeBranchName() {

    const saleWithBranch = sales.find(
        sale => sale.branch_name || sale.branch
    );

    const branch =
        employeeInfo?.branch ||
        employeeInfo?.branch_name ||
        employeeInfo?.branchName ||
        saleWithBranch?.branch_name ||
        saleWithBranch?.branch ||
        "My Assigned Branch";

    if ($("employeeBranchName")) {
        $("employeeBranchName").textContent = branch;
    }
}


// ============================================================
// SIDEBAR
// ============================================================

function setupSidebar() {

    const toggle = $("menuToggle");
    const sidebar = $("sidebar");

    if (!toggle || !sidebar) return;

    toggle.addEventListener("click", () => {
        sidebar.classList.toggle("show");
    });
}


// ============================================================
// LOGOUT
// ============================================================

function setupLogout() {

    const logoutBtn = $("logoutBtn");

    if (!logoutBtn) return;

    logoutBtn.addEventListener("click", (event) => {

        event.preventDefault();

        localStorage.removeItem("token");
        localStorage.removeItem("de_furniture_session");

        window.location.href = "../../index.html";
    });
}


// ============================================================
// LOAD TRANSACTIONS
// ============================================================

async function loadTransactions() {

    try {

        if ($("refreshBtn")) {
            $("refreshBtn").disabled = true;
        }

        /*
           No branch_id is sent from the frontend.

           The backend identifies the employee's assigned
           branch using the authenticated JWT token.
        */

        const [
            summaryResponse,
            salesResponse,
            paymentsResponse
        ] = await Promise.all([

            apiRequest("/reports/summary"),

            apiRequest("/reports/sales"),

            apiRequest("/reports/payments")

        ]);

        // Extract summary information.
        const summary = summaryResponse.summary || {};

        // Extract sales information.
        sales = Array.isArray(salesResponse.sales)
            ? salesResponse.sales
            : [];

        // Extract payment information.
        const allPayments = Array.isArray(paymentsResponse.payments)
            ? paymentsResponse.payments
            : [];


        // ----------------------------------------------------
        // IDENTIFY EMI SALES
        // ----------------------------------------------------

        const emiSaleIds = new Set(

            sales
                .filter(sale => {

                    const type = String(
                        sale.payment_type ||
                        sale.sale_type ||
                        ""
                    ).toLowerCase();

                    return type === "emi";
                })
                .map(sale => Number(sale.id))

        );


        // ----------------------------------------------------
        // FILTER EMI PAYMENTS
        // ----------------------------------------------------

        /*
           Only EMI payments are displayed separately.

           Cash sale initial payment is not displayed again
           because the cash sale itself is already a transaction.
        */

        payments = allPayments.filter(payment => {

            const saleId = Number(
                payment.sale_id ||
                payment.saleId
            );

            return emiSaleIds.has(saleId);
        });


        // ----------------------------------------------------
        // CREATE SALE MAP
        // ----------------------------------------------------

        // This map helps find a sale using its sale ID.
        const saleMap = new Map(

            sales.map(sale => [
                Number(sale.id),
                sale
            ])

        );


        // ----------------------------------------------------
        // PREPARE SALE TRANSACTIONS
        // ----------------------------------------------------

        const saleTransactions = sales.map(sale => {

            const paymentType =
                sale.payment_type ||
                sale.sale_type ||
                "Cash";

            return {

                ...sale,

                id: sale.id,

                sale_id: sale.id,

                type: String(paymentType).toUpperCase(),

                amount: Number(sale.total_amount || 0),

                // Product name comes from /reports/sales.
                product_name: sale.product_name || "-",

                date: sale.sale_date || sale.created_at,

                status: getSaleStatus(sale),

                kind: "Sale"

            };
        });


        // ----------------------------------------------------
        // PREPARE EMI PAYMENT TRANSACTIONS
        // ----------------------------------------------------

        const paymentTransactions = payments.map(payment => {

            const saleId = Number(
                payment.sale_id ||
                payment.saleId
            );

            // Find the related sale.
            const relatedSale = saleMap.get(saleId) || {};

            return {

                ...relatedSale,

                ...payment,

                id: payment.id,

                sale_id: saleId,

                customer_name:
                    payment.customer_name ||
                    relatedSale.customer_name ||
                    "-",

                customer_phone:
                    payment.customer_phone ||
                    relatedSale.customer_phone ||
                    relatedSale.phone ||
                    "-",

                // IMPORTANT:
                // Payment transaction gets product name
                // from its related sale.
                product_name:
                    payment.product_name ||
                    relatedSale.product_name ||
                    "-",

                items:
                    relatedSale.items ||
                    relatedSale.products ||
                    [],

                type: "PAYMENT",

                amount: Number(payment.amount || 0),

                date:
                    payment.payment_date ||
                    payment.created_at,

                status: payment.status || "Paid",

                kind: "Payment"

            };
        });


        // ----------------------------------------------------
        // COMBINE ALL TRANSACTIONS
        // ----------------------------------------------------

        transactions = [

            ...saleTransactions,

            ...paymentTransactions

        ];


        // ----------------------------------------------------
        // UPDATE PAGE
        // ----------------------------------------------------

        updateSummary(summary);

        updateEmployeeBranchName();

        renderTransactions();


    } catch (error) {

        console.error("Transaction loading error:", error);

        showToast(
            error.message || "Unable to load sales and payments.",
            "error"
        );

    } finally {

        if ($("refreshBtn")) {
            $("refreshBtn").disabled = false;
        }
    }
}


// ============================================================
// SUMMARY CARDS
// ============================================================

function updateSummary(summary = {}) {

    const totalSales = sales.reduce(
        (sum, sale) =>
            sum + Number(sale.total_amount || 0),
        0
    );


    // Separate cash sales.
    const cashSales = sales.filter(sale => {

        const type = String(
            sale.payment_type ||
            sale.sale_type ||
            ""
        ).toLowerCase();

        return type === "cash";
    });


    // Separate EMI sales.
    const emiSales = sales.filter(sale => {

        const type = String(
            sale.payment_type ||
            sale.sale_type ||
            ""
        ).toLowerCase();

        return type === "emi";
    });


    // Calculate cash sales amount.
    const cashTotal = cashSales.reduce(
        (sum, sale) =>
            sum + Number(sale.total_amount || 0),
        0
    );


    // Calculate EMI sales amount.
    const emiTotal = emiSales.reduce(
        (sum, sale) =>
            sum + Number(sale.total_amount || 0),
        0
    );


    // Cash sales are paid in full.
    const cashReceived = cashTotal;


    // EMI received amount comes from EMI payment records.
    const emiReceived = payments.reduce(
        (sum, payment) =>
            sum + Number(payment.amount || 0),
        0
    );


    // Calculate outstanding EMI amount.
    const emiOutstanding = emiSales.reduce(
        (sum, sale) =>
            sum + getDueAmount(sale),
        0
    );


    const totalReceived = cashReceived + emiReceived;


    // --------------------------------------------------------
    // TOTAL SALES
    // --------------------------------------------------------

    if ($("totalSales")) {
        $("totalSales").textContent = money(totalSales);
    }

    if ($("totalSalesCount")) {
        $("totalSalesCount").textContent =
            `${sales.length} transactions`;
    }


    // --------------------------------------------------------
    // CASH SALES
    // --------------------------------------------------------

    if ($("cashSales")) {
        $("cashSales").textContent = money(cashTotal);
    }

    if ($("cashSalesCount")) {
        $("cashSalesCount").textContent =
            `${cashSales.length} cash sales`;
    }


    // --------------------------------------------------------
    // EMI SALES
    // --------------------------------------------------------

    if ($("emiSales")) {
        $("emiSales").textContent = money(emiTotal);
    }

    if ($("emiSalesCount")) {
        $("emiSalesCount").textContent =
            `${emiSales.length} EMI sales`;
    }


    // --------------------------------------------------------
    // TOTAL RECEIVED
    // --------------------------------------------------------

    if ($("paymentsReceived")) {
        $("paymentsReceived").textContent =
            money(totalReceived);
    }

    if ($("paymentCount")) {
        $("paymentCount").textContent =
            `${cashSales.length + payments.length} collections`;
    }


    // --------------------------------------------------------
    // EMI OVERVIEW
    // --------------------------------------------------------

    if ($("emiTotalAmount")) {
        $("emiTotalAmount").textContent =
            money(emiTotal);
    }

    if ($("emiReceivedAmount")) {
        $("emiReceivedAmount").textContent =
            money(emiReceived);
    }

    if ($("emiOutstandingAmount")) {
        $("emiOutstandingAmount").textContent =
            money(emiOutstanding);
    }
}


// ============================================================
// TRANSACTION FILTERING AND SEARCH
// ============================================================

function filterTransactions() {

    const searchValue = $("salesSearch")
        ? $("salesSearch").value.toLowerCase().trim()
        : "";


    return transactions.filter(transaction => {

        // Filter by transaction type.
        let matchesFilter = true;

        if (activeFilter === "Cash") {

            matchesFilter = transaction.type === "CASH";

        } else if (activeFilter === "EMI") {

            matchesFilter = transaction.type === "EMI";

        } else if (activeFilter === "Payment") {

            matchesFilter = transaction.kind === "Payment";
        }


        if (!matchesFilter) return false;


        // Searchable transaction information.
        // Handled By has been removed completely.
        const searchableText = [

            transaction.invoice_number,

            transaction.invoice_no,

            transaction.customer_name,

            transaction.customer_phone,

            transaction.phone,

            transaction.id,

            transaction.sale_id,

            transaction.product_name,

            getProductName(transaction),

            transaction.type

        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();


        return searchableText.includes(searchValue);
    });
}


// ============================================================
// RENDER TRANSACTION TABLE
// ============================================================

function renderTransactions() {

    const table = $("salesTableBody");

    if (!table) return;

    const filtered = filterTransactions();


    if ($("recordCount")) {
        $("recordCount").textContent =
            `${filtered.length} records`;
    }


    // Show empty message when no transaction is found.
    if (!filtered.length) {

        table.innerHTML = `

            <tr>
                <td colspan="9" class="empty-message">
                    No transactions found.
                </td>
            </tr>

        `;

        return;
    }


    table.innerHTML = filtered.map(transaction => {

        const isPayment = transaction.kind === "Payment";

        const saleId = Number(
            transaction.sale_id ||
            transaction.id
        );

        const transactionId = isPayment
            ? `PAY-${transaction.id}`
            : `SALE-${transaction.id}`;

        const status = transaction.status || "Pending";


        // EMI sale with outstanding amount can collect payment.
        const canCollect =
            !isPayment &&
            transaction.type === "EMI" &&
            getDueAmount(transaction) > 0;


        return `

            <tr>

                <td>
                    ${escapeHTML(transactionId)}
                </td>

                <td>
                    ${escapeHTML(transaction.customer_name || "-")}
                </td>

                <td>
                    #${escapeHTML(saleId)}
                </td>

                <td>
                    ${escapeHTML(getProductName(transaction))}
                </td>

                <td>
                    ${formatDate(transaction.date)}
                </td>

                <td>
                    ${escapeHTML(transaction.type)}
                </td>

                <td>
                    ${money(transaction.amount)}
                </td>

                <td>

                    <span class="status-badge ${getStatusClass(status)}">
                        ${escapeHTML(status)}
                    </span>

                </td>

                <td>

                    <div class="table-actions">

                        ${
                            canCollect
                            ? `

                                <button
                                    type="button"
                                    class="action-btn collect-btn"
                                    data-action="collect"
                                    data-id="${saleId}">

                                    Collect

                                </button>

                            `
                            : ""
                        }

                        <button
                            type="button"
                            class="action-btn view-btn"
                            data-action="view"
                            data-id="${saleId}">

                            View

                        </button>

                    </div>

                </td>

            </tr>

        `;

    }).join("");
}


// ============================================================
// TRANSACTION DETAILS MODAL
// ============================================================

async function showDetails(saleId) {

    try {

        const response = await apiRequest(`/sales/${saleId}`);

        const sale = response.sale || {};

        const items = response.items || [];

        const salePayments = response.payments || [];

        const installments = response.installments || [];

        const details = $("transactionDetails");

        if (!details) return;


        // ----------------------------------------------------
        // PRODUCT INFORMATION
        // ----------------------------------------------------

        const productsHTML = items.length

            ? items.map(item => `

                <tr>

                    <td>
                        ${escapeHTML(
                            item.product_name ||
                            item.name ||
                            "-"
                        )}
                    </td>

                    <td>
                        ${Number(item.quantity || 0)}
                    </td>

                    <td>
                        ${money(item.unit_price || item.price)}
                    </td>

                    <td>
                        ${money(
                            Number(item.quantity || 0) *
                            Number(item.unit_price || item.price || 0)
                        )}
                    </td>

                </tr>

            `).join("")

            : `

                <tr>
                    <td colspan="4">
                        No product information found.
                    </td>
                </tr>

            `;


        // ----------------------------------------------------
        // PAYMENT HISTORY
        // ----------------------------------------------------

        const paymentHTML = salePayments.length

            ? salePayments.map(payment => `

                <tr>

                    <td>
                        ${formatDate(
                            payment.payment_date ||
                            payment.created_at
                        )}
                    </td>

                    <td>
                        ${money(payment.amount)}
                    </td>

                    <td>
                        ${escapeHTML(payment.notes || "-")}
                    </td>

                </tr>

            `).join("")

            : `

                <tr>
                    <td colspan="3">
                        No payment records found.
                    </td>
                </tr>

            `;


        // ----------------------------------------------------
        // EMI INSTALLMENT HISTORY
        // ----------------------------------------------------

        const installmentHTML = installments.length

            ? installments.map(installment => `

                <tr>

                    <td>
                        ${formatDate(installment.due_date)}
                    </td>

                    <td>
                        ${money(installment.amount)}
                    </td>

                    <td>
                        ${money(installment.paid_amount || 0)}
                    </td>

                    <td>
                        ${escapeHTML(installment.status || "-")}
                    </td>

                </tr>

            `).join("")

            : `

                <tr>
                    <td colspan="4">
                        No installment records found.
                    </td>
                </tr>

            `;


        // ----------------------------------------------------
        // DISPLAY SALE DETAILS
        // ----------------------------------------------------

        details.innerHTML = `

            <div class="details-section">

                <h4>Sale Information</h4>

                <div class="details-grid">

                    <p>
                        <strong>Invoice:</strong>
                        ${escapeHTML(
                            sale.invoice_number ||
                            sale.invoice_no ||
                            "-"
                        )}
                    </p>

                    <p>
                        <strong>Customer:</strong>
                        ${escapeHTML(sale.customer_name || "-")}
                    </p>

                    <p>
                        <strong>Phone:</strong>
                        ${escapeHTML(sale.customer_phone || "-")}
                    </p>

                    <p>
                        <strong>Branch:</strong>
                        ${escapeHTML(
                            sale.branch_name ||
                            sale.branch ||
                            "My Assigned Branch"
                        )}
                    </p>

                    <p>
                        <strong>Date:</strong>
                        ${formatDate(
                            sale.sale_date ||
                            sale.created_at
                        )}
                    </p>

                    <p>
                        <strong>Payment Type:</strong>
                        ${escapeHTML(
                            sale.payment_type ||
                            sale.sale_type ||
                            "-"
                        )}
                    </p>

                    <p>
                        <strong>Total Amount:</strong>
                        ${money(sale.total_amount)}
                    </p>

                    <p>
                        <strong>Paid Amount:</strong>
                        ${money(getPaidAmount(sale))}
                    </p>

                    <p>
                        <strong>Due Amount:</strong>
                        ${money(getDueAmount(sale))}
                    </p>

                </div>

            </div>


            <div class="details-section">

                <h4>Product Details</h4>

                <div class="table-responsive">

                    <table>

                        <thead>

                            <tr>
                                <th>Product</th>
                                <th>Quantity</th>
                                <th>Unit Price</th>
                                <th>Total</th>
                            </tr>

                        </thead>

                        <tbody>
                            ${productsHTML}
                        </tbody>

                    </table>

                </div>

            </div>


            <div class="details-section">

                <h4>Payment History</h4>

                <div class="table-responsive">

                    <table>

                        <thead>

                            <tr>
                                <th>Date</th>
                                <th>Amount</th>
                                <th>Notes</th>
                            </tr>

                        </thead>

                        <tbody>
                            ${paymentHTML}
                        </tbody>

                    </table>

                </div>

            </div>


            ${
                String(
                    sale.payment_type ||
                    sale.sale_type ||
                    ""
                ).toLowerCase() === "emi"

                ? `

                    <div class="details-section">

                        <h4>EMI Installments</h4>

                        <div class="table-responsive">

                            <table>

                                <thead>

                                    <tr>
                                        <th>Due Date</th>
                                        <th>Installment</th>
                                        <th>Paid</th>
                                        <th>Status</th>
                                    </tr>

                                </thead>

                                <tbody>
                                    ${installmentHTML}
                                </tbody>

                            </table>

                        </div>

                    </div>

                `

                : ""
            }

        `;


        // Show transaction details modal.
        if ($("transactionModal")) {
            $("transactionModal").classList.add("show");
        }

    } catch (error) {

        console.error("Transaction details error:", error);

        showToast(
            error.message || "Unable to load transaction details.",
            "error"
        );
    }
}


// Close transaction details modal.
function closeTransactionModal() {

    if ($("transactionModal")) {
        $("transactionModal").classList.remove("show");
    }
}


// ============================================================
// EMI COLLECTION MODAL
// ============================================================

// Reset EMI collection form.
function resetEmiForm() {

    selectedEmiSale = null;

    selectedEmiInstallment = null;

    emiInstallments = [];


    if ($("emiCollectionForm")) {
        $("emiCollectionForm").reset();
    }


    if ($("emiInstallmentSelect")) {

        $("emiInstallmentSelect").innerHTML = `

            <option value="">
                Select installment
            </option>

        `;
    }


    if ($("emiInstallmentInfo")) {
        $("emiInstallmentInfo").textContent = "";
    }


    if ($("emiSaleId")) {
        $("emiSaleId").value = "";
    }


    if ($("emiCustomerInfo")) {
        $("emiCustomerInfo").innerHTML = "";
    }
}


// ============================================================
// OPEN EMI COLLECTION
// ============================================================

async function openEmiCollection(saleId) {

    try {

        // Reset old form data before selecting a new sale.
        resetEmiForm();


        // Find the sale from already loaded transactions.
        const saleRecord = sales.find(
            sale => Number(sale.id) === Number(saleId)
        );


        if (!saleRecord) {

            showToast(
                "Sale information not found.",
                "error"
            );

            return;
        }


        if (getDueAmount(saleRecord) <= 0) {

            showToast(
                "No outstanding EMI amount found.",
                "error"
            );

            return;
        }


        // Load complete sale and installment information.
        const response = await apiRequest(`/sales/${saleId}`);


        selectedEmiSale = response.sale || saleRecord;


        const allInstallments =
            response.installments ||
            response.sale?.installments ||
            response.emi_installments ||
            [];


        // Keep installments with an unpaid remaining amount.
        // Carried Forward installments are also allowed.
        emiInstallments = allInstallments.filter(installment => {

            const status = String(
                installment.status || ""
            ).toLowerCase();

            const remaining = Math.max(
                0,
                Number(installment.amount || 0) -
                Number(installment.paid_amount || 0)
            );

            return status !== "paid" && remaining > 0;
        });


        if (!emiInstallments.length) {

            showToast(
                "No payable EMI installment is available.",
                "error"
            );

            return;
        }


        // Set sale ID.
        if ($("emiSaleId")) {
            $("emiSaleId").value = saleId;
        }


        // Show customer and sale information.
        if ($("emiCustomerInfo")) {

            $("emiCustomerInfo").innerHTML = `

                <p>
                    <strong>Customer:</strong>
                    ${escapeHTML(
                        selectedEmiSale.customer_name || "-"
                    )}
                </p>

                <p>
                    <strong>Invoice:</strong>
                    ${escapeHTML(
                        selectedEmiSale.invoice_number ||
                        selectedEmiSale.invoice_no ||
                        "-"
                    )}
                </p>

                <p>
                    <strong>Outstanding:</strong>
                    ${money(getDueAmount(selectedEmiSale))}
                </p>

            `;
        }


        // Populate installment dropdown.
        if ($("emiInstallmentSelect")) {

            $("emiInstallmentSelect").innerHTML = `

                <option value="">
                    Select installment
                </option>

                ${emiInstallments.map(installment => {

                    const remaining = Math.max(
                        0,
                        Number(installment.amount || 0) -
                        Number(installment.paid_amount || 0)
                    );

                    const installmentNumber =
                        installment.installment_number ||
                        installment.installment_no ||
                        installment.id;

                    return `

                        <option value="${Number(installment.id)}">

                            ${escapeHTML(installmentNumber)}
                            -
                            ${formatDate(installment.due_date)}
                            -
                            ${money(remaining)}

                        </option>

                    `;

                }).join("")}

            `;
        }


        // Show EMI collection modal.
        if ($("emiCollectionModal")) {
            $("emiCollectionModal").classList.add("show");
        }

    } catch (error) {

        console.error("Open EMI modal error:", error);

        showToast(
            error.message || "Unable to open EMI collection.",
            "error"
        );
    }
}


// ============================================================
// SELECT EMI INSTALLMENT
// ============================================================

function updateSelectedInstallment() {

    const installmentId = Number(
        $("emiInstallmentSelect")?.value
    );


    selectedEmiInstallment = emiInstallments.find(
        installment =>
            Number(installment.id) === installmentId
    );


    if (!selectedEmiInstallment) {

        if ($("emiInstallmentInfo")) {
            $("emiInstallmentInfo").textContent = "";
        }

        if ($("emiPaymentAmount")) {
            $("emiPaymentAmount").value = "";
        }

        return;
    }


    // Calculate remaining installment amount.
    const remaining = Math.max(
        0,
        Number(selectedEmiInstallment.amount || 0) -
        Number(selectedEmiInstallment.paid_amount || 0)
    );


    // Show remaining amount.
    if ($("emiInstallmentInfo")) {

        $("emiInstallmentInfo").textContent =
            `Remaining installment amount: ${money(remaining)}`;
    }


    // Automatically fill the remaining amount.
    if ($("emiPaymentAmount")) {

        $("emiPaymentAmount").value =
            remaining.toFixed(2);

        $("emiPaymentAmount").max = remaining;
    }
}


// ============================================================
// CLOSE EMI MODAL
// ============================================================

function closeEmiModal() {

    if ($("emiCollectionModal")) {
        $("emiCollectionModal").classList.remove("show");
    }

    resetEmiForm();
}


// ============================================================
// SUBMIT EMI PAYMENT
// ============================================================

async function submitEmiCollection(event) {

    event.preventDefault();


    if (!selectedEmiSale || !selectedEmiInstallment) {

        showToast(
            "Please select an EMI installment.",
            "error"
        );

        return;
    }


    const amount = Number(
        $("emiPaymentAmount")?.value || 0
    );


    const notes =
        $("emiPaymentNotes")?.value.trim() || "";


    // Calculate remaining installment amount.
    const remaining = Math.max(
        0,
        Number(selectedEmiInstallment.amount || 0) -
        Number(selectedEmiInstallment.paid_amount || 0)
    );


    // Validate payment amount.
    if (!Number.isFinite(amount) || amount <= 0) {

        showToast(
            "Enter a valid payment amount.",
            "error"
        );

        return;
    }


    if (amount > remaining) {

        showToast(
            `Payment cannot exceed ${money(remaining)}.`,
            "error"
        );

        return;
    }


    const submitButton = $("submitEmiPayment");


    try {

        if (submitButton) {

            submitButton.disabled = true;

            submitButton.textContent = "Processing...";
        }


        // Send EMI payment to the backend.
        await apiRequest(
            `/sales/${selectedEmiSale.id}/payments`,
            {
                method: "POST",

                body: {

                    installment_id: selectedEmiInstallment.id,

                    amount: amount,

                    notes: notes

                }
            }
        );


        // Close modal after successful payment.
        closeEmiModal();


        showToast(
            "EMI payment collected successfully."
        );


        // Reload updated sales and payment information.
        await loadTransactions();


    } catch (error) {

        console.error("EMI collection error:", error);

        showToast(
            error.message || "EMI payment collection failed.",
            "error"
        );

    } finally {

        if (submitButton) {

            submitButton.disabled = false;

            submitButton.textContent = "Collect Payment";
        }
    }
}


// ============================================================
// EVENT LISTENERS
// ============================================================

function setupEventListeners() {


    // --------------------------------------------------------
    // REFRESH TRANSACTIONS
    // --------------------------------------------------------

    if ($("refreshBtn")) {

        $("refreshBtn").addEventListener(
            "click",
            loadTransactions
        );
    }


    // --------------------------------------------------------
    // TRANSACTION FILTER TABS
    // --------------------------------------------------------

    document.querySelectorAll("[data-filter]").forEach(tab => {

        tab.addEventListener("click", () => {

            activeFilter = tab.dataset.filter || "All";


            // Remove active class from all tabs.
            document.querySelectorAll("[data-filter]").forEach(item => {

                item.classList.remove("active");

            });


            // Activate selected tab.
            tab.classList.add("active");


            renderTransactions();
        });
    });


    // --------------------------------------------------------
    // SEARCH TRANSACTIONS
    // --------------------------------------------------------

    if ($("salesSearch")) {

        $("salesSearch").addEventListener(
            "input",
            renderTransactions
        );
    }


    // --------------------------------------------------------
    // TRANSACTION TABLE ACTIONS
    // --------------------------------------------------------

    if ($("salesTableBody")) {

        $("salesTableBody").addEventListener("click", event => {

            const button = event.target.closest("[data-action]");

            if (!button) return;


            const action = button.dataset.action;

            const id = Number(button.dataset.id);

            if (!id) return;


            if (action === "view") {
                showDetails(id);
            }


            if (action === "collect") {
                openEmiCollection(id);
            }

        });
    }


    // --------------------------------------------------------
    // CLOSE TRANSACTION DETAILS MODAL
    // --------------------------------------------------------

    if ($("closeTransactionModal")) {

        $("closeTransactionModal").addEventListener(
            "click",
            closeTransactionModal
        );
    }


    if ($("closeDetailsBtn")) {

        $("closeDetailsBtn").addEventListener(
            "click",
            closeTransactionModal
        );
    }


    // --------------------------------------------------------
    // CLOSE EMI COLLECTION MODAL
    // --------------------------------------------------------

    if ($("closeEmiModal")) {

        $("closeEmiModal").addEventListener(
            "click",
            closeEmiModal
        );
    }


    if ($("cancelEmiCollection")) {

        $("cancelEmiCollection").addEventListener(
            "click",
            closeEmiModal
        );
    }


    // --------------------------------------------------------
    // SELECT EMI INSTALLMENT
    // --------------------------------------------------------

    if ($("emiInstallmentSelect")) {

        $("emiInstallmentSelect").addEventListener(
            "change",
            updateSelectedInstallment
        );
    }


    // --------------------------------------------------------
    // SUBMIT EMI COLLECTION FORM
    // --------------------------------------------------------

    if ($("emiCollectionForm")) {

        $("emiCollectionForm").addEventListener(
            "submit",
            submitEmiCollection
        );
    }


    // --------------------------------------------------------
    // CLOSE TRANSACTION MODAL BY CLICKING OUTSIDE
    // --------------------------------------------------------

    if ($("transactionModal")) {

        $("transactionModal").addEventListener("click", event => {

            if (event.target === $("transactionModal")) {

                closeTransactionModal();
            }

        });
    }


    // --------------------------------------------------------
    // CLOSE EMI MODAL BY CLICKING OUTSIDE
    // --------------------------------------------------------

    if ($("emiCollectionModal")) {

        $("emiCollectionModal").addEventListener("click", event => {

            if (event.target === $("emiCollectionModal")) {

                closeEmiModal();
            }

        });
    }
}


// ============================================================
// INITIALIZE SALES & PAYMENTS PAGE
// ============================================================

async function initializeSalesPayments() {

    // Validate employee login.
    const employee = getEmployeeSession();

    if (!employee) return;


    // Update employee information.
    updateEmployeeInfo(employee);


    // Set up page functionality.
    setupSidebar();

    setupLogout();

    setupEventListeners();


    // Load assigned branch sales and payment information.
    await loadTransactions();
}