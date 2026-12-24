
// ==========================================
// BRANCH MANAGEMENT
// Dhaka Electric & Furniture
// ==========================================

let branches = [];
let editIndex = -1;


// Get HTML element by ID
function el(id) {
    return document.getElementById(id);
}


// Escape HTML
function clean(text) {
    return String(text ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


// ==========================================
// LOAD BRANCHES FROM DATABASE
// ==========================================

async function loadBranches() {

    el("branchCardsGrid").innerHTML =
        "<p>Loading branches...</p>";

    try {

        const result = await apiRequest("/branches");

        if (!result.success) {
            throw new Error(result.message || "Failed to load branches");
        }

        branches = result.branches || [];

        renderBranches();

    } catch (error) {

        console.error("Load branches error:", error);

        el("branchCardsGrid").innerHTML = `
            <div class="empty-state">
                <h3>Unable to load branches</h3>
                <p>${clean(error.message)}</p>
            </div>
        `;

        el("branchCount").textContent = "0 branches";

    }
}


// ==========================================
// DISPLAY BRANCHES
// ==========================================

function renderBranches() {

    const grid = el("branchCardsGrid");

    el("branchCount").textContent =
        branches.length + " branch(es)";

    if (branches.length === 0) {

        grid.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-building"></i>
                <h3>No branches added yet</h3>
                <p>Click "Add new branch" to create your first branch.</p>
            </div>
        `;

        return;
    }

    let html = "";

    branches.forEach((branch, index) => {

        const isDeactive = branch.status === "Deactive";

        const employeeCount = branch.employeeCount || 0;

        html += `
            <div class="branch-box ${isDeactive ? "deactive" : ""}">

                <div class="bb-header">

                    <div class="bb-title">
                        <h4>${clean(branch.name)}</h4>
                        <span>Code: ${clean(branch.code)}</span>
                    </div>

                    <span class="status-badge ${isDeactive ? "deactive" : "active"}">
                        ${clean(branch.status)}
                    </span>

                </div>

                <div class="bb-body">

                    <p>
                        <i class="fa-solid fa-location-dot"></i>
                        <b>Address:</b>
                        ${branch.address ? clean(branch.address) : "N/A"}
                    </p>

                    <p>
                        <i class="fa-solid fa-phone"></i>
                        <b>Phone:</b>
                        ${branch.phone ? clean(branch.phone) : "N/A"}
                    </p>

                    <p>
                        <i class="fa-solid fa-users"></i>
                        <b>Employees:</b>
                        <span class="staff-count-badge">
                            ${employeeCount}
                        </span>
                    </p>

                </div>

                <div class="bb-footer">

                    <button type="button"
                            class="icon-btn edit"
                            onclick="openBranchForm(${index})">

                        <i class="fa-solid fa-pen"></i>
                        Edit

                    </button>

                    <button type="button"
                            class="icon-btn toggle"
                            onclick="toggleBranchStatus(${index})">

                        ${
                            isDeactive
                            ? '<i class="fa-solid fa-check"></i> Activate'
                            : '<i class="fa-solid fa-ban"></i> Deactive'
                        }

                    </button>

                </div>

            </div>
        `;

    });

    grid.innerHTML = html;
}


// ==========================================
// OPEN ADD / EDIT FORM
// ==========================================

window.openBranchForm = function(index) {

    editIndex = index;

    el("branchForm").reset();

    el("formMsg").textContent = "";

    if (index === -1) {

        el("modalTitle").textContent = "Add new branch";

        el("bSave").textContent = "Save branch";

        el("bStatus").value = "Active";

    } else {

        const branch = branches[index];

        el("modalTitle").textContent = "Edit branch";

        el("bSave").textContent = "Update branch";

        el("bName").value = branch.name || "";

        el("bCode").value = branch.code || "";

        el("bAddress").value = branch.address || "";

        el("bPhone").value = branch.phone || "";

        el("bStatus").value = branch.status || "Active";

    }

    el("branchModal").classList.remove("hidden");
};


// ==========================================
// CLOSE FORM
// ==========================================

el("addBranchBtn").onclick = function() {

    openBranchForm(-1);

};


el("bCancel").onclick = function() {

    el("branchModal").classList.add("hidden");

};


// ==========================================
// ADD OR UPDATE BRANCH
// ==========================================

el("branchForm").onsubmit = async function(event) {

    event.preventDefault();

    const name = el("bName").value.trim();

    const code = el("bCode").value.trim().toUpperCase();

    const address = el("bAddress").value.trim();

    const phone = el("bPhone").value.trim();

    const status = el("bStatus").value;

    if (!name || !code) {

        el("formMsg").textContent =
            "Branch name and code are required.";

        return;

    }

    const branchData = {
        name,
        code,
        address,
        phone,
        status
    };

    const saveButton = el("bSave");

    const originalText = saveButton.textContent;

    saveButton.disabled = true;

    saveButton.textContent = "Saving...";

    try {

        let result;

        if (editIndex === -1) {

            // ADD NEW BRANCH

            result = await apiRequest(
                "/branches",
                "POST",
                branchData
            );

        } else {

            // UPDATE EXISTING BRANCH

            const branchId = branches[editIndex].id;

            result = await apiRequest(
                "/branches/" + branchId,
                "PUT",
                branchData
            );

        }

        if (!result.success) {
            throw new Error(result.message || "Failed to save branch");
        }

        el("branchModal").classList.add("hidden");

        await loadBranches();

    } catch (error) {

        console.error("Save branch error:", error);

        el("formMsg").textContent = error.message;

    } finally {

        saveButton.disabled = false;

        saveButton.textContent = originalText;

    }

};


// ==========================================
// ACTIVATE / DEACTIVATE BRANCH
// ==========================================

window.toggleBranchStatus = async function(index) {

    const branch = branches[index];

    const newStatus =
        branch.status === "Active" ? "Deactive" : "Active";

    const message = newStatus === "Deactive"
        ? "Do you want to deactivate this branch?"
        : "Do you want to activate this branch?";

    if (!confirm(message)) {
        return;
    }

    try {

        const result = await apiRequest(
            "/branches/" + branch.id + "/status",
            "PATCH",
            { status: newStatus }
        );

        if (!result.success) {
            throw new Error(result.message || "Status update failed");
        }

        await loadBranches();

    } catch (error) {

        console.error("Branch status error:", error);

        alert(error.message);

    }

};


// ==========================================
// LOGOUT
// ==========================================

el("logoutBtn").onclick = function() {

    if (confirm("Do you want to log out?")) {

        localStorage.removeItem("token");

        window.location.href = "../../index.html";

    }

};


// ==========================================
// INITIAL LOAD
// ==========================================

loadBranches();
