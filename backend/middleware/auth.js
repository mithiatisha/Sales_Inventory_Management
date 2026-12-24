
// JWT package import
const jwt = require("jsonwebtoken");

// Token verify করার middleware
const verifyToken = (req, res, next) => {
    try {
        // Request header থেকে Authorization নেওয়া
        const authHeader = req.headers.authorization;

        // Token না থাকলে access বন্ধ
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Access denied. Token is required."
            });
        }

        // Bearer শব্দ বাদ দিয়ে শুধু token নেওয়া
        const token = authHeader.split(" ")[1];

        // JWT secret দিয়ে token যাচাই
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        // Verified user information request-এ রাখা
        req.user = decoded;

        // পরবর্তী middleware বা API-তে যাওয়া
        next();

    } catch (error) {
      console.log("JWT Verification Error:", error.message);

      return res.status(401).json({
        success: false,
        message: "Invalid or expired token"
       });
    }
};


// নির্দিষ্ট role-এর user-কে অনুমতি দেওয়ার middleware
const allowRoles = (...roles) => {
    return (req, res, next) => {

        // User-এর role অনুমোদিত কি না পরীক্ষা
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission."
            });
        }

        // অনুমতি থাকলে পরবর্তী ধাপে যাওয়া
        next();
    };
};


// অন্য file-এ middleware ব্যবহার করার জন্য export
module.exports = {
    verifyToken,
    allowRoles
};
