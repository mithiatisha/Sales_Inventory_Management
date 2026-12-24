
/* ==========================================
   APPROVALS & REQUESTS
   Database + API Version
   OWNER PANEL ONLY
========================================== */

let currentUser = null;
let allRequests = [];
let activeFilter = "All";
let selectedRequestId = null;


// ==========================================
// HELPER FUNCTIONS
// ==========================================

function el(id) {
    return document.getElementById(id);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function formatDate(dateValue) {
    if (!dateValue) return "-";

    const date = new Date(dateValue);

    if (isNaN(date.getTime())) return "-";

    return date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatAmount(amount) {
    return Number(amount || 0).toLocaleString("en-BD", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function showToast(message, type = "success") {
    const toast = el("approvalToast");
    if (!toast) return;

    toast.textContent = message;
    toast.className = "approval-toast show " + type;

    setTimeout(() => {
        toast.className = "approval-toast";
    }, 3000);
}

function openModal(id) {
    el(id)?.classList.remove("hidden");
}

function closeModal(id) {
    el(id)?.classList.add("hidden");
}


// ==========================================
// LOAD LOGGED-IN USER
// ==========================================

async function loadCurrentUser() {
    const response = await apiRequest("/auth/me");

    if (!response.success || !response.user) {
        throw new Error("Unable to load user information.");
    }

    currentUser = response.user;

    if (String(currentUser.role).toLowerCase() !== "owner") {
        throw new Error("Only the owner can access approvals.");
    }
}


// ==========================================
// LOAD APPROVAL REQUESTS
// ==========================================

async function loadRequests() {
    try {
        const response = await apiRequest("/approvals");

        if (!response.success) {
            throw new Error(response.message || "Failed to load requests.");
        }

        allRequests = response.requests || [];

        updateSummary(allRequests);
        renderRequests();

    } catch (error) {
        console.error("Load Requests Error:", error);
        showToast(error.message, "error");

        const tableBody = el("requestTableBody");

        if (tableBody) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="7" class="empty-message">
                        Unable to load approval requests.
                    </td>
                </tr>
            `;
        }
    }
}


// ==========================================
// SUMMARY CARDS
// ==========================================

function updateSummary(requests) {
    el("totalRequests").textContent = requests.length;

    el("pendingRequests").textContent =
        requests.filter(r => r.status === "Pending").length;

    el("approvedRequests").textContent =
        requests.filter(r => r.status === "Approved").length;

    el("rejectedRequests").textContent =
        requests.filter(r => r.status === "Rejected").length;
}


// ==========================================
// RENDER REQUEST TABLE
// ==========================================

function renderRequests() {
    const tableBody = el("requestTableBody");
    if (!tableBody) return;

    const searchValue = (el("requestSearch")?.value || "")
        .trim()
        .toLowerCase();

    let filteredRequests = allRequests.filter(request => {
        const matchesStatus =
            activeFilter === "All" ||
            request.status === activeFilter;

        const searchableText = [
            request.id,
            request.request_type,
            request.employee_name,
            request.branch_name,
            request.reference_id,
            request.reason,
            request.status
        ].join(" ").toLowerCase();

        return matchesStatus &&
            searchableText.includes(searchValue);
    });

    filteredRequests.sort((a, b) =>
        new Date(b.requested_at) - new Date(a.requested_at)
    );

    if (filteredRequests.length === 0) {
        tableBody.innerHTML = `
            <tr>
                <td colspan="7" class="empty-message">
                    No requests found.
                </td>
            </tr>
        `;
        return;
    }

    tableBody.innerHTML = filteredRequests.map(request => {
        const status = request.status || "Pending";

        return `
            <tr>
                <td>
                    <span class="approval-id">
                        ${escapeHTML(request.id)}
                    </span>
                </td>

                <td>
                    <span class="approval-type">
                        ${escapeHTML(request.request_type)}
                    </span>
                </td>

                <td>${escapeHTML(request.employee_name)}</td>

                <td>${escapeHTML(request.branch_name)}</td>

                <td>${formatDate(request.requested_at)}</td>

                <td>
                    <span class="approval-status ${escapeHTML(status.toLowerCase())}">
                        ${escapeHTML(status)}
                    </span>
                </td>

                <td>
                    <button
                        class="approval-view-btn"
                        data-request-id="${escapeHTML(request.id)}"
                        type="button">
                        View Details
                    </button>
                </td>
            </tr>
        `;
    }).join("");

    tableBody.querySelectorAll(".approval-view-btn").forEach(button => {
        button.addEventListener("click", () => {
            openRequestDetails(button.dataset.requestId);
        });
    });
}


// ==========================================
// VIEW REQUEST DETAILS
// ==========================================

function openRequestDetails(requestId) {
    const request = allRequests.find(
        item => String(item.id) === String(requestId)
    );

    if (!request) {
        showToast("Request not found.", "error");
        return;
    }

    selectedRequestId = request.id;

    const content = el("requestDetailsContent");

    content.innerHTML = `
        <div class="request-detail-list">

            <div class="request-detail-item">
                <label>Request ID</label>
                <p>${escapeHTML(request.id)}</p>
            </div>

            <div class="request-detail-item">
                <label>Request Type</label>
                <p>${escapeHTML(request.request_type)}</p>
            </div>

            <div class="request-detail-item">
                <label>Employee Name</label>
                <p>${escapeHTML(request.employee_name)}</p>
            </div>

            <div class="request-detail-item">
                <label>Employee ID</label>
                <p>${escapeHTML(request.employee_id)}</p>
            </div>

            <div class="request-detail-item">
                <label>Branch</label>
                <p>${escapeHTML(request.branch_name)}</p>
            </div>

            <div class="request-detail-item">
                <label>Reference ID</label>
                <p>${escapeHTML(request.reference_id || "Not provided")}</p>
            </div>

            <div class="request-detail-item">
                <label>Requested Amount</label>
                <p>${formatAmount(request.requested_amount)}</p>
            </div>

            <div class="request-detail-item">
                <label>Reason / Details</label>
                <p>${escapeHTML(request.reason || "Not provided")}</p>
            </div>

            <div class="request-detail-item">
                <label>Submitted On</label>
                <p>${formatDate(request.requested_at)}</p>
            </div>

            <div class="request-detail-item">
                <label>Status</label>
                <p>
                    <span class="approval-status ${escapeHTML(
                        String(request.status).toLowerCase()
                    )}">
                        ${escapeHTML(request.status)}
                    </span>
                </p>
            </div>

            ${
                request.reviewed_at
                    ? `
                        <div class="request-detail-item">
                            <label>Reviewed On</label>
                            <p>${formatDate(request.reviewed_at)}</p>
                        </div>
                    `
                    : ""
            }

        </div>
    `;

    const decisionArea = el("ownerDecisionArea");

    if (request.status === "Pending") {
        decisionArea?.classList.remove("hidden");
    } else {
        decisionArea?.classList.add("hidden");
    }

    openModal("detailsModal");
}


// ==========================================
// APPROVE / REJECT REQUEST
// ==========================================

async function updateRequestStatus(newStatus) {
    if (!selectedRequestId) {
        showToast("Please select a request first.", "error");
        return;
    }

    if (!["Approved", "Rejected"].includes(newStatus)) {
        showToast("Invalid request status.", "error");
        return;
    }

    const request = allRequests.find(
        item => String(item.id) === String(selectedRequestId)
    );

    if (!request || request.status !== "Pending") {
        showToast("This request has already been reviewed.", "error");
        return;
    }

    const approveButton = el("approveRequestBtn");
    const rejectButton = el("rejectRequestBtn");

    try {
        if (approveButton) approveButton.disabled = true;
        if (rejectButton) rejectButton.disabled = true;

        const response = await apiRequest(
            `/approvals/${selectedRequestId}/decision`,
            "PATCH",
            { decision: newStatus }
        );

        if (!response.success) {
            throw new Error(response.message || "Unable to update request.");
        }

        closeModal("detailsModal");
        selectedRequestId = null;

        showToast(
            newStatus === "Approved"
                ? "Request approved successfully."
                : "Request rejected successfully."
        );

        await loadRequests();

    } catch (error) {
        console.error("Approval Decision Error:", error);
        showToast(error.message, "error");

    } finally {
        if (approveButton) approveButton.disabled = false;
        if (rejectButton) rejectButton.disabled = false;
    }
}


// ==========================================
// FILTER TABS
// ==========================================

function updateActiveTab() {
    document.querySelectorAll(".approval-tab").forEach(tab => {
        tab.classList.toggle(
            "active",
            tab.dataset.filter === activeFilter
        );
    });
}


// ==========================================
// EVENT LISTENERS
// ==========================================

function setupEventListeners() {

    // Filter tabs
    document.querySelectorAll(".approval-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            activeFilter = tab.dataset.filter;
            updateActiveTab();
            renderRequests();
        });
    });

    // Search
    el("requestSearch")?.addEventListener("input", renderRequests);

    // Close details modal
    el("closeDetailsModal")?.addEventListener("click", () => {
        closeModal("detailsModal");
        selectedRequestId = null;
    });

    // Approve
    el("approveRequestBtn")?.addEventListener("click", () => {
        updateRequestStatus("Approved");
    });

    // Reject
    el("rejectRequestBtn")?.addEventListener("click", () => {
        updateRequestStatus("Rejected");
    });

    // Close modal by clicking outside
    document.querySelectorAll(".approval-modal").forEach(modal => {
        modal.addEventListener("click", event => {
            if (event.target === modal) {
                modal.classList.add("hidden");
                selectedRequestId = null;
            }
        });
    });
}


// ==========================================
// INITIALIZE PAGE
// ==========================================

document.addEventListener("DOMContentLoaded", async function () {
    setupEventListeners();

    try {
        await loadCurrentUser();

        el("requestHeading").textContent = "All Employee Requests";

        el("requestSubheading").textContent =
            "Review and manage requests from all branches";

        await loadRequests();

    } catch (error) {
        console.error("Approval Page Error:", error);

        const tableBody = el("requestTableBody");

        if (tableBody) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="7" class="empty-message">
                        ${escapeHTML(error.message)}
                    </td>
                </tr>
            `;
        }
    }
});
