
document.addEventListener("DOMContentLoaded", function () {
    "use strict";

    const $ = (id) => document.getElementById(id);

    let sales = [];
    let payments = [];
    let transactions = [];
    let activeFilter = "All";

    let selectedEmiSale = null;
    let selectedEmiInstallment = null;
    let emiInstallments = [];

    // =========================================
    // COMMON HELPERS
    // =========================================

    const money = (amount) =>
        "৳ " + Number(amount || 0).toLocaleString("en-BD", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });

    const escapeHTML = (value) =>
        String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);

    const formatDate = (date) => {
        if (!date) return "N/A";

        const parsed = new Date(date);

        if (isNaN(parsed.getTime())) return "N/A";

        return parsed.toLocaleDateString("en-GB");
    };

    const getPaidAmount = (sale) =>
        Number(
            sale.total_paid ??
            sale.paid_amount ??
            sale.totalPaid ??
            0
        );

    const getDueAmount = (sale) =>
        Number(
            sale.due_amount ??
            sale.dueAmount ??
            Math.max(
                0,
                Number(sale.total_amount || 0) - getPaidAmount(sale)
            )
        );

    function showToast(message) {
        const toast = $("salesToast");

        toast.textContent = message;
        toast.classList.add("show");

        setTimeout(() => {
            toast.classList.remove("show");
        }, 3000);
    }

    function getBranchQuery() {
        const branch = $("branchFilter").value;

        return branch
            ? `?branch=${encodeURIComponent(branch)}`
            : "";
    }

    function getSaleStatus(sale) {
        const total = Number(sale.total_amount || 0);
        const paid = getPaidAmount(sale);

        if (paid >= total) return "Paid";
        if (paid > 0) return "Partial";

        return "Due";
    }

    function getStatusClass(status) {
        return String(status || "")
            .toLowerCase()
            .replace(/\s+/g, "-");
    }

    // =========================================
    // LOAD BRANCHES
    // =========================================

    async function loadBranches() {
        const response = await apiRequest("/branches");

        const branches = response.branches || [];

        $("branchFilter").innerHTML =
            '<option value="">All Branches</option>' +
            branches.map(branch => `
                <option value="${branch.id}">
                    ${escapeHTML(branch.name)}
                </option>
            `).join("");
    }

    // =========================================
    // LOAD TRANSACTIONS
    // =========================================

    async function loadTransactions() {
        try {
            $("salesTableBody").innerHTML = `
                <tr>
                    <td colspan="9" class="empty-cell">
                        Loading transactions...
                    </td>
                </tr>
            `;

            const query = getBranchQuery();

            const [
                summaryResponse,
                salesResponse,
                paymentsResponse
            ] = await Promise.all([
                apiRequest("/reports/summary" + query),
                apiRequest("/reports/sales" + query),
                apiRequest("/reports/payments" + query)
            ]);

            const summary = summaryResponse.summary || {};

            // SALES
            sales = (salesResponse.sales || []).map(sale => ({
                ...sale,

                type: String(sale.payment_type || "").toUpperCase(),

                amount: Number(sale.total_amount || 0),

                handled_by: sale.sold_by_name || "N/A",

                date: sale.sale_date,

                status: getSaleStatus(sale),

                kind: "Sale"
            }));

            // EMI SALE IDs
            const emiSaleIds = new Set(
                sales
                    .filter(sale => sale.type === "EMI")
                    .map(sale => Number(sale.id))
            );

            // EMI COLLECTIONS ONLY
            // Cash sale payment records are not displayed.

            payments = (paymentsResponse.payments || [])
                .filter(payment =>
                    emiSaleIds.has(Number(payment.sale_id))
                )
                .map(payment => ({
                    ...payment,

                    type: "EMI Collection",

                    amount: Number(payment.amount || 0),

                    handled_by:
                        payment.received_by_name || "N/A",

                    date: payment.payment_date,

                    status: "Received",

                    kind: "Payment"
                }));

            // COMBINE TRANSACTIONS
            transactions = [...sales, ...payments].sort(
                (a, b) =>
                    new Date(b.date) - new Date(a.date)
            );

            updateSummary(summary);
            renderTransactions();

        } catch (error) {
            console.error(error);

            $("salesTableBody").innerHTML = `
                <tr>
                    <td colspan="9" class="empty-cell">
                        Failed to load transactions.
                    </td>
                </tr>
            `;

            showToast(error.message || "Failed to load data.");
        }
    }

    // =========================================
    // SUMMARY
    // =========================================

    function updateSummary(summary) {

        const cashSales = sales.filter(
            sale => sale.type === "CASH"
        );

        const emiSales = sales.filter(
            sale => sale.type === "EMI"
        );

        const totalSales = sales.reduce(
            (sum, sale) => sum + sale.amount,
            0
        );

        const cashTotal = cashSales.reduce(
            (sum, sale) => sum + sale.amount,
            0
        );

        const emiTotal = emiSales.reduce(
            (sum, sale) => sum + sale.amount,
            0
        );

        // Cash sale payments count as received.
        const cashReceived = cashSales.reduce(
            (sum, sale) => sum + getPaidAmount(sale),
            0
        );

        // EMI collection records count as EMI received.
        const emiReceived = payments.reduce(
            (sum, payment) => sum + payment.amount,
            0
        );

        const emiOutstanding = emiSales.reduce(
            (sum, sale) => sum + getDueAmount(sale),
            0
        );

        const totalReceived = cashReceived + emiReceived;

        const cashPaymentCount = cashSales.filter(
            sale => getPaidAmount(sale) > 0
        ).length;

        const paymentCount = cashPaymentCount + payments.length;

        $("totalSales").textContent = money(totalSales);

        $("totalSalesCount").textContent =
            `${sales.length} transactions`;

        $("cashSales").textContent = money(cashTotal);

        $("cashSalesCount").textContent =
            `${cashSales.length} transactions`;

        $("emiSales").textContent = money(emiTotal);

        $("emiSalesCount").textContent =
            `${emiSales.length} transactions`;

        $("paymentsReceived").textContent =
            money(totalReceived);

        $("paymentCount").textContent =
            `${paymentCount} received payments`;

        $("emiTotalAmount").textContent =
            money(emiTotal);

        $("emiReceivedAmount").textContent =
            money(emiReceived);

        $("emiOutstandingAmount").textContent =
            money(emiOutstanding);
    }

    // =========================================
    // RENDER TRANSACTIONS
    // =========================================

    function renderTransactions() {

        const search = $("salesSearch")
            .value.toLowerCase().trim();

        const filtered = transactions.filter(item => {

            let matchesTab = false;

            if (activeFilter === "All") {
                matchesTab = true;

            } else if (activeFilter === "Payment") {
                matchesTab = item.kind === "Payment";

            } else {
                matchesTab =
                    item.kind === "Sale" &&
                    item.type === activeFilter.toUpperCase();
            }

            const searchText = [
                item.invoice_number,
                item.customer_name,
                item.customer_phone,
                item.branch,
                item.handled_by,
                item.type
            ].join(" ").toLowerCase();

            return matchesTab && searchText.includes(search);
        });

        $("recordCount").textContent =
            `${filtered.length} records`;

        if (!filtered.length) {
            $("salesTableBody").innerHTML = `
                <tr>
                    <td colspan="9" class="empty-cell">
                        No transactions found.
                    </td>
                </tr>
            `;

            return;
        }

        $("salesTableBody").innerHTML = filtered.map(item => {

            const transactionId =
                item.kind === "Payment"
                    ? `${item.invoice_number || "N/A"} / P${item.id}`
                    : item.invoice_number || "N/A";

            const typeClass =
                item.kind === "Payment"
                    ? "type-payment"
                    : item.type === "CASH"
                        ? "type-cash"
                        : "type-emi";

            const displayType =
                item.kind === "Payment"
                    ? "EMI Collection"
                    : item.type;

            const actionButtons = item.kind === "Payment"
                ? `
                    <button class="view-btn"
                            data-kind="Payment"
                            data-id="${item.id}">
                        <i class="fa-solid fa-eye"></i> View
                    </button>
                `
                : `
                    ${item.type === "EMI" && getDueAmount(item) > 0
                        ? `
                            <button class="collect-emi-btn"
                                    data-id="${item.id}">
                                <i class="fa-solid fa-hand-holding-dollar"></i>
                                Collect
                            </button>
                        `
                        : ""
                    }

                    <button class="view-btn"
                            data-kind="Sale"
                            data-id="${item.id}">
                        <i class="fa-solid fa-eye"></i> View
                    </button>
                `;

            return `
                <tr>
                    <td class="transaction-id">
                        ${escapeHTML(transactionId)}
                    </td>

                    <td>
                        <span class="customer-name">
                            ${escapeHTML(item.customer_name || "N/A")}
                        </span>
                        <br>
                        <small>
                            ${escapeHTML(item.customer_phone || "")}
                        </small>
                    </td>

                    <td>${escapeHTML(item.branch || item.branch_name || "N/A")}</td>

                    <td class="handled-name">
                        ${escapeHTML(item.handled_by || "N/A")}
                    </td>

                    <td>${formatDate(item.date)}</td>

                    <td>
                        <span class="type-badge ${typeClass}">
                            ${escapeHTML(displayType)}
                        </span>
                    </td>

                    <td>${money(item.amount)}</td>

                    <td>
                        <span class="status-badge status-${getStatusClass(item.status)}">
                            ${escapeHTML(item.status)}
                        </span>
                    </td>

                    <td>${actionButtons}</td>
                </tr>
            `;
        }).join("");
    }

    // =========================================
    // TRANSACTION DETAILS
    // =========================================

    async function showDetails(id, kind) {
        try {
            const item = kind === "Payment"
                ? payments.find(payment =>
                    Number(payment.id) === Number(id)
                )
                : sales.find(sale =>
                    Number(sale.id) === Number(id)
                );

            if (!item) return;

            const saleId = kind === "Payment"
                ? item.sale_id
                : item.id;

            const response = await apiRequest(`/sales/${saleId}`);

            const sale = response.sale || {};
            const items = response.items || [];
            const salePayments = response.payments || [];
            const installments = response.installments || [];

            let html = `
                <div class="detail-grid">

                    <div class="detail-item">
                        <span>Invoice</span>
                        <strong>
                            ${escapeHTML(sale.invoice_number || item.invoice_number || "N/A")}
                        </strong>
                    </div>

                    <div class="detail-item">
                        <span>Customer</span>
                        <strong>
                            ${escapeHTML(sale.customer_name || item.customer_name || "N/A")}
                        </strong>
                    </div>

                    <div class="detail-item">
                        <span>Phone</span>
                        <strong>
                            ${escapeHTML(sale.customer_phone || item.customer_phone || "N/A")}
                        </strong>
                    </div>

                    <div class="detail-item">
                        <span>Branch</span>
                        <strong>
                            ${escapeHTML(sale.branch_name || item.branch || "N/A")}
                        </strong>
                    </div>

                    <div class="detail-item">
                        <span>Payment Type</span>
                        <strong>
                            ${escapeHTML(sale.payment_type || item.payment_type || item.type || "N/A")}
                        </strong>
                    </div>

                    <div class="detail-item">
                        <span>Sale Date</span>
                        <strong>${formatDate(sale.sale_date)}</strong>
                    </div>

                    <div class="detail-item">
                        <span>Total Amount</span>
                        <strong>${money(sale.total_amount)}</strong>
                    </div>

                    <div class="detail-item">
                        <span>Paid Amount</span>
                        <strong>${money(response.paid_amount)}</strong>
                    </div>

                    <div class="detail-item detail-full">
                        <span>Outstanding Due</span>
                        <strong>${money(response.due_amount)}</strong>
                    </div>

                </div>
            `;

            if (kind === "Payment") {
                html += `
                    <div class="detail-products">
                        <h4>Selected EMI Collection</h4>

                        <div class="detail-product-row">
                            <span>Collection Amount</span>
                            <strong>${money(item.amount)}</strong>
                        </div>

                        <div class="detail-product-row">
                            <span>Collection Date</span>
                            <strong>${formatDate(item.payment_date)}</strong>
                        </div>

                        <div class="detail-product-row">
                            <span>Received By</span>
                            <strong>${escapeHTML(item.received_by_name || "N/A")}</strong>
                        </div>
                    </div>
                `;
            }

            html += `
                <div class="detail-products">
                    <h4>Products</h4>

                    <table class="sales-table">
                        <thead>
                            <tr>
                                <th>Product</th>
                                <th>Code</th>
                                <th>Quantity</th>
                                <th>Amount</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${items.map(product => `
                                <tr>
                                    <td>${escapeHTML(product.product_name || "N/A")}</td>
                                    <td>${escapeHTML(product.product_code || "N/A")}</td>
                                    <td>${Number(product.quantity || 0)}</td>
                                    <td>${money(product.line_total ?? product.total_price ?? 0)}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>

                <div class="detail-products">
                    <h4>EMI Collection History</h4>

                    <table class="sales-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Amount</th>
                                <th>Received By</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${salePayments.map(payment => `
                                <tr>
                                    <td>${formatDate(payment.payment_date)}</td>
                                    <td>${money(payment.amount)}</td>
                                    <td>${escapeHTML(payment.received_by_name || "N/A")}</td>
                                </tr>
                            `).join("") || `
                                <tr>
                                    <td colspan="3">No payment records found.</td>
                                </tr>
                            `}
                        </tbody>
                    </table>
                </div>
            `;

            if (installments.length) {
                html += `
                    <div class="detail-products">
                        <h4>EMI Installments</h4>

                        <table class="sales-table">
                            <thead>
                                <tr>
                                    <th>Installment</th>
                                    <th>Due Date</th>
                                    <th>Amount</th>
                                    <th>Paid</th>
                                    <th>Status</th>
                                </tr>
                            </thead>

                            <tbody>
                                ${installments.map(inst => `
                                    <tr>
                                        <td>${inst.installment_number}</td>
                                        <td>${formatDate(inst.due_date)}</td>
                                        <td>${money(inst.amount)}</td>
                                        <td>${money(inst.paid_amount)}</td>
                                        <td>${escapeHTML(inst.status)}</td>
                                    </tr>
                                `).join("")}
                            </tbody>
                        </table>
                    </div>
                `;
            }

            $("transactionDetails").innerHTML = html;
            $("transactionModal").classList.remove("hidden");

        } catch (error) {
            console.error(error);

            showToast(
                error.message || "Could not load transaction details."
            );
        }
    }

    // =========================================
    // RESET EMI FORM
    // =========================================

    function resetEmiForm() {

        selectedEmiSale = null;
        selectedEmiInstallment = null;
        emiInstallments = [];

        $("emiSaleId").value = "";

        $("emiCustomerInfo").innerHTML = "";
        $("emiInstallmentInfo").innerHTML = "";

        $("emiInstallmentSelect").innerHTML =
            '<option value="">Select installment</option>';

        $("emiPaymentAmount").value = "";
        $("emiPaymentAmount").disabled = true;
        $("emiPaymentAmount").removeAttribute("max");

        $("submitEmiPayment").disabled = true;
        $("emiPaymentNotes").value = "";
    }

    // =========================================
    // OPEN EMI COLLECTION MODAL
    // =========================================

    async function openEmiCollection(saleId) {

        const sale = sales.find(item =>
            Number(item.id) === Number(saleId)
        );

        if (!sale || sale.type !== "EMI") {
            showToast("EMI sale not found.");
            return;
        }

        if (getDueAmount(sale) <= 0) {
            showToast("This EMI sale is already fully paid.");
            return;
        }

        resetEmiForm();

        selectedEmiSale = sale;

        $("emiSaleId").value = sale.id;

        $("emiCollectionModal").classList.remove("hidden");

        $("emiCustomerInfo").innerHTML = `
            <div class="emi-collection-info">

                <div>
                    <span>Customer</span>
                    <strong>${escapeHTML(sale.customer_name || "N/A")}</strong>
                </div>

                <div>
                    <span>Invoice</span>
                    <strong>${escapeHTML(sale.invoice_number || "N/A")}</strong>
                </div>

                <div>
                    <span>Total Amount</span>
                    <strong>${money(sale.total_amount)}</strong>
                </div>

                <div>
                    <span>Already Paid</span>
                    <strong>${money(getPaidAmount(sale))}</strong>
                </div>

                <div>
                    <span>Outstanding Due</span>
                    <strong>${money(getDueAmount(sale))}</strong>
                </div>

                <div>
                    <span>Branch</span>
                    <strong>${escapeHTML(sale.branch || sale.branch_name || "N/A")}</strong>
                </div>

            </div>
        `;

        $("emiInstallmentSelect").innerHTML =
            '<option value="">Loading installments...</option>';

        try {

            const response = await apiRequest(`/sales/${sale.id}`);

            // Only unpaid installments can be selected.
            emiInstallments = (response.installments || [])
                .filter(inst => {

                    const remaining =
                        Number(inst.amount || 0) -
                        Number(inst.paid_amount || 0);

                    return remaining > 0 &&
                        !["Paid", "Carried Forward"].includes(inst.status);
                });

            if (!emiInstallments.length) {

                $("emiInstallmentSelect").innerHTML =
                    '<option value="">No unpaid installments</option>';

                showToast("No unpaid installments available.");

                return;
            }

            $("emiInstallmentSelect").innerHTML =
                '<option value="">Select installment</option>' +
                emiInstallments.map(inst => {

                    const remaining =
                        Number(inst.amount || 0) -
                        Number(inst.paid_amount || 0);

                    return `
                        <option value="${inst.id}">
                            Installment ${inst.installment_number}
                            - ${formatDate(inst.due_date)}
                            - ${money(remaining)} Due
                        </option>
                    `;
                }).join("");

        } catch (error) {

            console.error(error);

            $("emiInstallmentSelect").innerHTML =
                '<option value="">Failed to load installments</option>';

            showToast(
                error.message || "Unable to load installments."
            );
        }
    }

    // =========================================
    // UPDATE SELECTED INSTALLMENT
    // =========================================

    function updateSelectedInstallment() {

        const installmentId =
            Number($("emiInstallmentSelect").value);

        selectedEmiInstallment = emiInstallments.find(
            inst => Number(inst.id) === installmentId
        );

        if (!selectedEmiInstallment) {

            $("emiInstallmentInfo").innerHTML = "";

            $("emiPaymentAmount").value = "";
            $("emiPaymentAmount").disabled = true;
            $("emiPaymentAmount").removeAttribute("max");

            $("submitEmiPayment").disabled = true;

            return;
        }

        const installment = selectedEmiInstallment;

        const installmentAmount = Number(installment.amount || 0);
        const alreadyPaid = Number(installment.paid_amount || 0);

        const remaining = Number(
            (installmentAmount - alreadyPaid).toFixed(2)
        );

        $("emiInstallmentInfo").innerHTML = `
            <div class="emi-collection-info">

                <div>
                    <span>Installment Number</span>
                    <strong>${installment.installment_number}</strong>
                </div>

                <div>
                    <span>Due Date</span>
                    <strong>${formatDate(installment.due_date)}</strong>
                </div>

                <div>
                    <span>Installment Amount</span>
                    <strong>${money(installmentAmount)}</strong>
                </div>

                <div>
                    <span>Already Paid</span>
                    <strong>${money(alreadyPaid)}</strong>
                </div>

                <div>
                    <span>Remaining Amount</span>
                    <strong>${money(remaining)}</strong>
                </div>

                <div>
                    <span>Status</span>
                    <strong>${escapeHTML(installment.status)}</strong>
                </div>

            </div>

            <p class="emi-partial-note">
                Partial payment করলে বাকি টাকা পরবর্তী unpaid
                installments-এর মধ্যে সমানভাবে ভাগ হবে।
            </p>
        `;

        $("emiPaymentAmount").value = "";
        $("emiPaymentAmount").max = remaining;
        $("emiPaymentAmount").placeholder =
            `Maximum ${remaining.toFixed(2)}`;

        $("emiPaymentAmount").disabled = false;
        $("submitEmiPayment").disabled = false;
    }

    // =========================================
    // CLOSE EMI MODAL
    // =========================================

    function closeEmiModal() {

        $("emiCollectionModal").classList.add("hidden");

        $("emiCollectionForm").reset();

        resetEmiForm();
    }

    // =========================================
    // SUBMIT EMI COLLECTION
    // =========================================

    async function submitEmiCollection(event) {

        event.preventDefault();

        if (!selectedEmiSale) {
            showToast("Please select an EMI sale.");
            return;
        }

        if (!selectedEmiInstallment) {
            showToast("Please select an installment month.");
            return;
        }

        const amount = Number($("emiPaymentAmount").value);

        const installmentAmount =
            Number(selectedEmiInstallment.amount || 0);

        const alreadyPaid =
            Number(selectedEmiInstallment.paid_amount || 0);

        const installmentDue = Number(
            (installmentAmount - alreadyPaid).toFixed(2)
        );

        const notes = $("emiPaymentNotes").value.trim();

        if (!Number.isFinite(amount) || amount <= 0) {
            showToast("Enter a valid payment amount.");
            return;
        }

        if (amount > installmentDue + 0.001) {
            showToast(
                "Payment cannot exceed the selected installment's remaining amount."
            );
            return;
        }

        const button = $("submitEmiPayment");

        button.disabled = true;
        button.innerHTML = "Processing...";

        try {

            const response = await apiRequest(
                `/sales/${selectedEmiSale.id}/payments`,
                "POST",
                {
                    installment_id: selectedEmiInstallment.id,
                    amount: amount,
                    notes: notes
                }
            );

            closeEmiModal();

            showToast(
                response.message ||
                "EMI payment collected successfully."
            );

            await loadTransactions();

        } catch (error) {

            console.error(error);

            showToast(
                error.message || "EMI collection failed."
            );

        } finally {

            button.disabled = !selectedEmiInstallment;
            button.innerHTML =
                '<i class="fa-solid fa-money-bill-wave"></i> Collect Payment';
        }
    }

    // =========================================
    // TABLE EVENTS
    // =========================================

    $("salesTableBody").addEventListener("click", function (event) {

        const collectButton =
            event.target.closest(".collect-emi-btn");

        if (collectButton) {
            openEmiCollection(collectButton.dataset.id);
            return;
        }

        const viewButton =
            event.target.closest(".view-btn");

        if (viewButton) {
            showDetails(
                viewButton.dataset.id,
                viewButton.dataset.kind
            );
        }
    });

    // =========================================
    // TAB EVENTS
    // =========================================

    document.querySelectorAll(".sales-tab").forEach(tab => {

        tab.addEventListener("click", function () {

            document.querySelector(".sales-tab.active")
                ?.classList.remove("active");

            this.classList.add("active");

            activeFilter = this.dataset.filter;

            renderTransactions();
        });
    });

    // =========================================
    // SEARCH AND FILTER
    // =========================================

    $("salesSearch").addEventListener(
        "input",
        renderTransactions
    );

    $("branchFilter").addEventListener(
        "change",
        loadTransactions
    );

    $("refreshBtn").addEventListener(
        "click",
        loadTransactions
    );

    // =========================================
    // TRANSACTION MODAL EVENTS
    // =========================================

    function closeTransactionModal() {
        $("transactionModal").classList.add("hidden");
    }

    $("closeTransactionModal").addEventListener(
        "click",
        closeTransactionModal
    );

    $("closeDetailsBtn").addEventListener(
        "click",
        closeTransactionModal
    );

    $("transactionModal").addEventListener(
        "click",
        function (event) {
            if (event.target === this) {
                closeTransactionModal();
            }
        }
    );

    // =========================================
    // EMI MODAL EVENTS
    // =========================================

    $("emiInstallmentSelect").addEventListener(
        "change",
        updateSelectedInstallment
    );

    $("closeEmiModal").addEventListener(
        "click",
        closeEmiModal
    );

    $("cancelEmiCollection").addEventListener(
        "click",
        closeEmiModal
    );

    $("emiCollectionModal").addEventListener(
        "click",
        function (event) {
            if (event.target === this) {
                closeEmiModal();
            }
        }
    );

    $("emiCollectionForm").addEventListener(
        "submit",
        submitEmiCollection
    );

    // =========================================
    // LOGOUT
    // =========================================

    $("logoutBtn").addEventListener("click", function () {

        localStorage.removeItem("token");
        localStorage.removeItem("de_furniture_session");

        window.location.href = "../../index.html";
    });

    // =========================================
    // INITIALIZE
    // =========================================

    async function init() {

        try {

            await loadBranches();
            await loadTransactions();

        } catch (error) {

            console.error(error);

            showToast(
                error.message || "Page initialization failed."
            );
        }
    }

    init();
});
