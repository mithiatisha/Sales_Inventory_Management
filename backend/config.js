// .env file থেকে database ও server-এর গোপন configuration load করবে
require("dotenv").config();

// Server এবং database-এর configuration এক জায়গায় রাখা
const config = {

    // Backend server 5000 port-এ চলবে
    // .env-তে PORT দেওয়া থাকলে সেটি ব্যবহার করবে
    port: process.env.PORT || 5000,

    // MariaDB database connection information
    database: {

        // Database server-এর address (সাধারণত localhost)
        host: process.env.DB_HOST,

        // Database username (সাধারণত root)
        user: process.env.DB_USER,

        // Database password
        password: process.env.DB_PASSWORD,

        // যে database-এর সঙ্গে connect করব
        database: process.env.DB_NAME,

        // MariaDB port (সাধারণত 3306)
        port: process.env.DB_PORT || 3306
    }
};

// অন্য JavaScript file থেকে config ব্যবহার করার জন্য export
module.exports = config;