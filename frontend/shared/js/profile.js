
document.addEventListener("DOMContentLoaded", async function () {
    const nameElement = document.getElementById("userName");
    const roleElement = document.getElementById("userRole");
    const avatarElement = document.getElementById("userAvatar");

    if (!nameElement || !roleElement || !avatarElement) return;

    try {
        const response = await apiRequest("/auth/me");

        if (!response.success || !response.user) {
            throw new Error("Could not load user profile");
        }

        const user = response.user;

        nameElement.textContent = user.name;
        roleElement.textContent = user.role;
        avatarElement.textContent = user.name.charAt(0).toUpperCase();

    } catch (error) {
        console.error("Profile Error:", error);
        nameElement.textContent = "User";
        roleElement.textContent = "Unknown";
        avatarElement.textContent = "U";
    }
});
