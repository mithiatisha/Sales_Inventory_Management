
// Backend server URL
const API_URL = "http://localhost:5000/api";

// API request function
async function apiRequest(endpoint, method = "GET", data = null) {

    // Login token নেওয়া
    const token = localStorage.getItem("token");

    // Request settings
    const options = {
        method: method,
        headers: {
            "Content-Type": "application/json"
        }
    };

    // Token থাকলে request-এর সঙ্গে পাঠানো
    if (token) {
        options.headers.Authorization = `Bearer ${token}`;
    }

    // Data থাকলে JSON হিসেবে পাঠানো
    if (data !== null) {
        options.body = JSON.stringify(data);
    }

    try {
        const response = await fetch(API_URL + endpoint, options);
        const result = await response.json();

        // API error হলে
        if (!response.ok) {
            throw new Error(result.message || "Something went wrong");
        }

        return result;

    } catch (error) {
        console.error("API Error:", error.message);
        throw error;
    }
}
