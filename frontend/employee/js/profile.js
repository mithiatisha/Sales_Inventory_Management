
document.addEventListener("DOMContentLoaded", () => {

    // Check employee login session
    if (!checkEmployeeSession()) return;

    // Load logged-in employee information
    loadEmployeeProfile();

    // Initialize sidebar
    initializeSidebar();

    // Initialize logout
    initializeLogout();

});


// ============================================
// 1. CHECK EMPLOYEE SESSION
// ============================================

function checkEmployeeSession() {

    const token = localStorage.getItem("token");

    const session = JSON.parse(
        localStorage.getItem("de_furniture_session") || "null"
    );

    // Only logged-in Employee can access this page.
    if (!token || !session || session.role !== "Employee") {

        window.location.href = "login.html";
        return false;
    }

    return true;
}


// ============================================
// 2. LOAD EMPLOYEE PROFILE
// ============================================

async function loadEmployeeProfile() {

    const loading = document.getElementById("profileLoading");
    const details = document.getElementById("profileDetails");
    const errorBox = document.getElementById("profileError");

    try {

        loading.style.display = "block";
        details.style.display = "none";
        errorBox.style.display = "none";

        // Get employee profile from backend API.
        const result = await apiRequest(
            "/employee-profile/my-profile"
        );

        if (!result.success || !result.employee) {
            throw new Error(result.message || "Profile not found.");
        }

        const employee = result.employee;

        // Display employee name in header.
        document.getElementById("employeeName").textContent =
            employee.name || "N/A";

        // Display employee role in header.
        document.getElementById("employeeRole").textContent =
            employee.role || "Employee";

        // Display first letter of employee name.
        document.getElementById("profileAvatar").textContent =
            employee.name
                ? employee.name.trim().charAt(0).toUpperCase()
                : "E";

        // Display personal information.
        document.getElementById("name").textContent =
            employee.name || "N/A";

        document.getElementById("employeeCode").textContent =
            employee.employee_code || "N/A";

        document.getElementById("phone").textContent =
            employee.phone || "N/A";

        document.getElementById("branch").textContent =
            employee.branch_name || "N/A";

        document.getElementById("role").textContent =
            employee.role || "Employee";

        document.getElementById("status").textContent =
            employee.status || "N/A";

        document.getElementById("joiningDate").textContent =
            formatDate(employee.joining_date);

        // Hide loading and show profile information.
        loading.style.display = "none";
        details.style.display = "grid";

    } catch (error) {

        console.error("Employee Profile Error:", error);

        loading.style.display = "none";

        errorBox.textContent =
            error.message || "Unable to load employee profile.";

        errorBox.style.display = "block";
    }
}


// ============================================
// 3. FORMAT JOINING DATE
// ============================================

function formatDate(date) {

    if (!date) return "N/A";

    const formattedDate = new Date(date);

    if (isNaN(formattedDate.getTime())) {
        return "N/A";
    }

    return formattedDate.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric"
    });
}


// ============================================
// 4. MOBILE SIDEBAR TOGGLE
// ============================================

function initializeSidebar() {

    const menuToggle = document.getElementById("menuToggle");
    const sidebar = document.getElementById("sidebar");

    if (menuToggle && sidebar) {

        menuToggle.addEventListener("click", () => {

            sidebar.classList.toggle("active");

        });

    }
}


// ============================================
// 5. EMPLOYEE LOGOUT
// ============================================

function initializeLogout() {

    const logoutBtn = document.getElementById("logoutBtn");

    if (!logoutBtn) return;

    logoutBtn.addEventListener("click", (event) => {

        event.preventDefault();

        const confirmLogout = confirm(
            "Are you sure you want to logout?"
        );

        if (!confirmLogout) return;

        localStorage.removeItem("token");
        localStorage.removeItem("de_furniture_session");

        window.location.href = "login.html";
    });
}
