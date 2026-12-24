
/* =================================
   OWNER PROFILE MANAGEMENT
   Dhaka Electric & Furniture
================================= */

document.addEventListener("DOMContentLoaded", async function () {

    // =================================
    // 1. CHECK LOGIN
    // =================================

    const token = localStorage.getItem("token");

    if (!token) {
        alert("Please login first.");
        window.location.replace("../../index.html");
        return;
    }

    // =================================
    // 2. HTML ELEMENTS
    // =================================

    const profileName = document.getElementById("profileName");
    const profileEmail = document.getElementById("profileEmail");
    const profilePhone = document.getElementById("profilePhone");

    const profilePassword = document.getElementById("profilePassword");
    const confirmPassword = document.getElementById("confirmPassword");

    const profileForm = document.getElementById("profileForm");
    const profileMessage = document.getElementById("profileMessage");
    const emailHelp = document.getElementById("emailHelp");

    // =================================
    // 3. LOAD OWNER PROFILE
    // =================================

    let currentUser;

    async function loadProfile() {
        try {

            const response = await apiRequest("/auth/me");

            if (!response.success || !response.user) {
                throw new Error("Unable to load profile.");
            }

            currentUser = response.user;

            if (currentUser.role !== "Owner") {
                alert("Only Owner can access this page.");
                window.location.replace("../../index.html");
                return false;
            }

            profileName.value = currentUser.name || "";
            profileEmail.value = currentUser.email || "";
            profilePhone.value = currentUser.phone || "";

            // Email can be changed
            profileEmail.readOnly = false;

            if (emailHelp) {
                emailHelp.textContent =
                    "You can update your email address.";
            }

            return true;

        } catch (error) {

            console.error("Profile loading error:", error);

            alert("Session expired. Please login again.");

            localStorage.removeItem("token");

            window.location.replace("../../index.html");

            return false;
        }
    }

    const profileLoaded = await loadProfile();

    if (!profileLoaded) return;

    // =================================
    // 4. UPDATE OWNER PROFILE
    // =================================

    profileForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        const newName = profileName.value.trim();
        const newEmail = profileEmail.value.trim().toLowerCase();
        const newPhone = profilePhone.value.trim();

        const newPassword = profilePassword.value;
        const confirmNewPassword = confirmPassword.value;

        profileMessage.textContent = "";

        // Required fields
        if (!newName || !newEmail) {

            profileMessage.style.color = "red";
            profileMessage.textContent =
                "Name and email are required.";

            return;
        }

        // Email validation
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailPattern.test(newEmail)) {

            profileMessage.style.color = "red";
            profileMessage.textContent =
                "Please enter a valid email address.";

            return;
        }

        // Password validation
        if (newPassword || confirmNewPassword) {

            if (newPassword.length < 6) {

                profileMessage.style.color = "red";
                profileMessage.textContent =
                    "Password must contain at least 6 characters.";

                return;
            }

            if (newPassword !== confirmNewPassword) {

                profileMessage.style.color = "red";
                profileMessage.textContent =
                    "Passwords do not match.";

                return;
            }
        }

        try {

            const updateData = {
                name: newName,
                email: newEmail,
                phone: newPhone,
                password: newPassword
            };

            const response = await apiRequest(
                "/auth/profile",
                "PUT",
                updateData
            );

            if (!response.success) {
                throw new Error(response.message || "Profile update failed.");
            }

            // Update current profile
            currentUser = response.user;

            // Clear password fields
            profilePassword.value = "";
            confirmPassword.value = "";

            profileMessage.style.color = "green";
            profileMessage.textContent =
                "Profile updated successfully!";

            // Update sidebar information
            const userName = document.getElementById("userName");
            const userRole = document.getElementById("userRole");
            const userAvatar = document.getElementById("userAvatar");

            if (userName) {
                userName.textContent = currentUser.name;
            }

            if (userRole) {
                userRole.textContent = "Owner";
            }

            if (userAvatar) {
                userAvatar.textContent =
                    currentUser.name.charAt(0).toUpperCase();
            }

        } catch (error) {

            console.error("Profile update error:", error);

            profileMessage.style.color = "red";
            profileMessage.textContent = error.message;

        }

    });

    // =================================
    // 5. LOGOUT
    // =================================

    const logoutBtn = document.getElementById("logoutBtn");

    if (logoutBtn) {

        logoutBtn.addEventListener("click", function () {

            if (confirm("Are you sure you want to logout?")) {

                localStorage.removeItem("token");

                window.location.replace("../../index.html");

            }

        });

    }

});
