// mysql2 package থেকে promise-based connection import
const mysql = require("mysql2/promise");

// config.js থেকে database information নেওয়া
const config = require("../config");

// MariaDB database connection তৈরি
const db = mysql.createPool({

    // Database server address
    host: config.database.host,

    // Database username
    user: config.database.user,

    // Database password
    password: config.database.password,

    // Database name
    database: config.database.database,

    // Database port
    port: config.database.port,

    // একসঙ্গে একাধিক connection ব্যবহার করতে পারবে
    waitForConnections: true,

    // সর্বোচ্চ 10টি connection রাখা যাবে
    connectionLimit: 10,

    // Connection queue-এর জন্য সীমা নেই
    queueLimit: 0
});

// অন্য file থেকে database ব্যবহার করার জন্য export
module.exports = db;