
document.addEventListener("DOMContentLoaded", function () {

    const form = document.getElementById("settingsForm");
    const saveMsg = document.getElementById("saveMsg");
    const logoutBtn = document.getElementById("logoutBtn");

    function el(id) {
        return document.getElementById(id);
    }

    // =====================================
    // LOAD SETTINGS FROM DATABASE
    // =====================================

    async function loadSettings() {

        try {
            const response = await apiRequest("/settings");

            if (!response.success) {
                throw new Error("Failed to load settings.");
            }

            const settings = response.settings;

            el("maxDiscount").value = settings.maxDiscount;
            el("allowCoupons").value = settings.allowCoupons;
            el("emiInterest").value = settings.emiInterest;
            el("emiTenures").value = settings.emiTenures;
            el("strictEmiRules").checked = settings.strictEmiRules;

        } catch (error) {
            console.error("Settings Load Error:", error);
            showMessage(error.message, "red");
        }
    }

    // =====================================
    // SAVE SETTINGS TO DATABASE
    // =====================================

    form.addEventListener("submit", async function (e) {

        e.preventDefault();

        const settings = {
            maxDiscount: Number(el("maxDiscount").value),
            allowCoupons: el("allowCoupons").value,
            emiInterest: Number(el("emiInterest").value),
            emiTenures: el("emiTenures").value.trim(),
            strictEmiRules: el("strictEmiRules").checked
        };

        try {

            const response = await apiRequest(
                "/settings",
                "PUT",
                settings
            );

            if (!response.success) {
                throw new Error(response.message || "Failed to save settings.");
            }

            showMessage("Settings saved successfully!", "green");

        } catch (error) {

            console.error("Settings Save Error:", error);
            showMessage(error.message, "red");

        }

    });

    // =====================================
    // SHOW MESSAGE
    // =====================================

    function showMessage(message, color) {

        saveMsg.textContent = message;
        saveMsg.style.color = color;

        setTimeout(() => {
            saveMsg.textContent = "";
        }, 3000);
    }

    // =====================================
    // LOGOUT
    // =====================================

    if (logoutBtn) {

        logoutBtn.addEventListener("click", function () {

            if (confirm("Do you want to log out?")) {
                localStorage.removeItem("token");
                window.location.href = "../../index.html";
            }

        });

    }

    loadSettings();

});
