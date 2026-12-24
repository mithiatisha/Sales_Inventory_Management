
let currentRole = "owner";

// =====================================
// SELECT OWNER OR EMPLOYEE
// =====================================

function selectRole(role) {
    currentRole = role;

    const isEmployee = role === "employee";

    document.getElementById("ownerTab")
        .classList.toggle("active", !isEmployee);

    document.getElementById("employeeTab")
        .classList.toggle("active", isEmployee);

    document.getElementById("emailLabel").textContent =
        isEmployee ? "Employee Name" : "Owner Email";

    document.getElementById("email").type =
        isEmployee ? "text" : "email";

    document.getElementById("email").placeholder =
        isEmployee ? "Enter employee name" : "Enter owner email";

    document.getElementById("employeeIdGroup")
        .classList.toggle("hidden", !isEmployee);

    document.getElementById("employeeBranchGroup")
        .classList.toggle("hidden", !isEmployee);

    document.getElementById("employeeId").required = isEmployee;
    document.getElementById("employeeBranch").required = isEmployee;

    document.getElementById("loginForm").reset();
    document.getElementById("message").textContent = "";
}

// =====================================
// LOGIN FORM SUBMISSION
// =====================================

document.getElementById("loginForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const message = document.getElementById("message");
    const button = document.querySelector(".login-submit");

    const loginValue = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    if (!loginValue || !password) {
        message.style.color = "red";
        message.textContent = "Please enter your login information.";
        return;
    }

    let endpoint;
    let loginData;

    // Store the branch name entered during employee login.
    let enteredBranchName = "";

    if (currentRole === "owner") {
        endpoint = "/auth/owner-login";

        loginData = {
            email: loginValue,
            password: password
        };

    } else {
        const employeeId = document.getElementById("employeeId").value.trim();
        enteredBranchName = document.getElementById("employeeBranch").value.trim();

        if (!employeeId || !enteredBranchName) {
            message.style.color = "red";
            message.textContent = "Please enter Employee ID and Branch Name.";
            return;
        }

        endpoint = "/auth/employee-login";

        loginData = {
            name: loginValue,
            employee_code: employeeId,
            branch: enteredBranchName,
            password: password
        };
    }

    button.disabled = true;
    message.style.color = "blue";
    message.textContent = "Checking login...";

    try {
        // Remove any previous login session.
        localStorage.removeItem("token");
        localStorage.removeItem("de_furniture_session");

        const result = await apiRequest(endpoint, "POST", loginData);

        if (!result.success || !result.token) {
            throw new Error(result.message || "Login failed.");
        }

        const user = currentRole === "owner"
            ? result.owner
            : result.employee;

        if (!user) {
            throw new Error("User information was not received.");
        }

        // Save the branch name entered at login with employee information.
        const loggedInUser = currentRole === "employee"
            ? { ...user, branch: enteredBranchName }
            : user;

        // Save JWT token.
        localStorage.setItem("token", result.token);

        // Save logged-in user session.
        localStorage.setItem("de_furniture_session", JSON.stringify({
            role: currentRole === "owner" ? "Owner" : "Employee",
            owner: currentRole === "owner" ? loggedInUser : null,
            employee: currentRole === "employee" ? loggedInUser : null
        }));

        message.style.color = "green";
        message.textContent = "Login successful!";

        // Redirect according to the logged-in user's role.
        if (currentRole === "owner") {
            window.location.href = "/frontend/owner/pages/dashboard.html";
        } else {
            window.location.href = "/frontend/employee/pages/dashboard.html";
        }

    } catch (error) {
        message.style.color = "red";
        message.textContent = error.message;

    } finally {
        button.disabled = false;
    }
});
