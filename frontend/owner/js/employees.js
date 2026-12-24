(function () {
    const el = id => document.getElementById(id);

    let employees = [];
    let branches = [];
    let editingCode = null;

    // Check login
    if (!localStorage.getItem("token")) {
        window.location.replace("../../index.html");
        return;
    }

    function clean(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;",
            '"': "&quot;", "'": "&#39;"
        })[char]);
    }

    // Load employees and branches from database
    async function loadData() {
        try {
            const [employeeRes, branchRes] = await Promise.all([
                apiRequest("/employees"),
                apiRequest("/branches")
            ]);

            employees = employeeRes.employees || [];
            branches = (branchRes.branches || []).filter(
                branch => branch.status === "Active"
            );

            renderEmployees();
        } catch (error) {
            el("employeeCardsGrid").innerHTML =
                `<p style="color:red;">${clean(error.message)}</p>`;
        }
    }

    // Fill branch dropdown
    function fillBranchDropdown(selectedBranch = "") {
        el("empBranch").innerHTML = branches.map(branch =>
            `<option value="${clean(branch.name)}"
                ${branch.name === selectedBranch ? "selected" : ""}>
                ${clean(branch.name)}
            </option>`
        ).join("");
    }

    // Display employee cards
    function renderEmployees() {
        el("empCount").textContent = `${employees.length} employee(s)`;

        if (!employees.length) {
            el("employeeCardsGrid").innerHTML =
                `<p style="grid-column:1/-1;text-align:center;color:#7b8796;padding:40px;">
                    No employees added yet.
                </p>`;
            return;
        }

        el("employeeCardsGrid").innerHTML = employees.map((emp, index) => {
            const inactive = emp.status === "Deactive";

            return `
                <div class="employee-card ${inactive ? "deactive" : ""}">
                    <div class="emp-header">
                        <div class="emp-info">
                            <h4>${clean(emp.name)}</h4>
                            <span>ID: ${clean(emp.employee_code)}</span>
                        </div>
                        <span class="status-badge ${inactive ? "deactive" : "active"}">
                            ${clean(emp.status)}
                        </span>
                    </div>

                    <div class="emp-body">
                        <p><i class="fa-solid fa-phone" style="width:20px;color:#7b8796;"></i>
                            <b>Phone:</b> ${clean(emp.phone)}</p>
                        <p><i class="fa-solid fa-code-branch" style="width:20px;color:#7b8796;"></i>
                            <b>Branch:</b> ${clean(emp.branch)}</p>
                    </div>

                    <div class="emp-footer">
                        <button type="button" class="icon-btn edit" data-edit="${index}">
                            <i class="fa-solid fa-pen"></i> Edit
                        </button>
                        <button type="button"
                            class="icon-btn toggle ${inactive ? "activate" : ""}"
                            data-toggle="${index}">
                            ${inactive
                                ? '<i class="fa-solid fa-check"></i> Activate'
                                : '<i class="fa-solid fa-ban"></i> Deactive'}
                        </button>
                    </div>
                </div>
            `;
        }).join("");
    }

    // Open add/edit modal
    function openEmployeeForm(index = -1) {
        el("employeeForm").reset();
        el("formMsg").textContent = "";

        const emp = index >= 0 ? employees[index] : null;
        editingCode = emp ? emp.employee_code : null;

        fillBranchDropdown(emp?.branch || "");

        el("modalTitle").textContent = emp ? "Edit Employee" : "Add New Employee";
        el("eSave").textContent = emp ? "Update Employee" : "Save Employee";

        el("empName").value = emp?.name || "";
        el("empId").value = emp?.employee_code || "";
        el("empPhone").value = emp?.phone || "";
        el("empPassword").value = "";
        el("empStatus").value = emp?.status || "Active";

        el("employeeModal").classList.remove("hidden");
    }

    // Add or update employee
    el("employeeForm").addEventListener("submit", async function (e) {
        e.preventDefault();

        const name = el("empName").value.trim();
        const employee_code = el("empId").value.trim();
        const phone = el("empPhone").value.trim();
        const password = el("empPassword").value.trim();
        const branch = el("empBranch").value;
        const status = el("empStatus").value;

        if (!name || !employee_code || !phone || !branch) {
            el("formMsg").textContent = "Please fill in all required fields.";
            return;
        }

        if (!editingCode && !password) {
            el("formMsg").textContent = "Password is required for a new employee.";
            return;
        }

        const data = {
            name,
            employee_code,
            phone,
            email: employees.find(emp => emp.employee_code === editingCode)?.email || "",
            branch,
            status
        };

        if (password) data.password = password;

        try {
            el("eSave").disabled = true;
            el("eSave").textContent = "Saving...";

            if (editingCode) {
                await apiRequest(
                    `/employees/${encodeURIComponent(editingCode)}`,
                    "PUT",
                    data
                );
            } else {
                await apiRequest("/employees", "POST", data);
            }

            el("employeeModal").classList.add("hidden");
            await loadData();

        } catch (error) {
            el("formMsg").textContent = error.message;
        } finally {
            el("eSave").disabled = false;
            el("eSave").textContent = editingCode ? "Update Employee" : "Save Employee";
        }
    });

    // Edit and status buttons
    el("employeeCardsGrid").addEventListener("click", async function (e) {
        const editButton = e.target.closest("[data-edit]");
        const toggleButton = e.target.closest("[data-toggle]");

        if (editButton) {
            openEmployeeForm(Number(editButton.dataset.edit));
        }

        if (toggleButton) {
            const emp = employees[Number(toggleButton.dataset.toggle)];

            if (!confirm(`Change status of ${emp.name}?`)) return;

            try {
                await apiRequest(
                    `/employees/${encodeURIComponent(emp.employee_code)}/status`,
                    "PATCH"
                );
                await loadData();
            } catch (error) {
                alert(error.message);
            }
        }
    });

    // Modal controls
    el("addEmpBtn").addEventListener("click", () => openEmployeeForm());
    el("eCancel").addEventListener("click", () => {
        el("employeeModal").classList.add("hidden");
    });

    // Logout
    el("logoutBtn").addEventListener("click", () => {
        if (confirm("Do you want to log out?")) {
            localStorage.removeItem("token");
            localStorage.removeItem("de_furniture_session");
            window.location.href = "../../index.html";
        }
    });

    loadData();
})();s