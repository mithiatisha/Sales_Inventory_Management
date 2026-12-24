
(function () {
    var LOW_STOCK_LIMIT = 5;

    var COLOURS = [
        { dark: "#3776cc", light: "#e7f0ff" },
        { dark: "#249765", light: "#e6f7ef" },
        { dark: "#d48a28", light: "#fff1df" },
        { dark: "#8056c9", light: "#f0eaff" },
        { dark: "#0e9fb5", light: "#e0f6fa" },
        { dark: "#d9534f", light: "#fdeaea" },
        { dark: "#c2559a", light: "#fbe9f3" }
    ];

    var products = [];
    var customers = [];
    var branches = [];
    var coupons = [];
    var cart = {};
    var appliedCoupon = null;
    var paymentMode = "cash";
    var selectedCategory = "All";
    var selectedCustomer = null;
    var searchResults = [];
    var saving = false;

    function el(id) {
        return document.getElementById(id);
    }

    function money(number) {
        return "৳ " + (Number(number) || 0).toLocaleString("en-IN", {
            maximumFractionDigits: 2
        });
    }

    function safe(value) {
        return String(value || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    // =====================================
    // BANGLADESH PHONE NUMBER VALIDATION
    // =====================================

    function normalizePhone(phone) {
        return String(phone || "").replace(/[\s-]/g, "");
    }

    function isValidBangladeshPhone(phone) {
        var cleanPhone = normalizePhone(phone);

        // Must be 11 digits and start with 013-019
        return /^01[3-9]\d{8}$/.test(cleanPhone);
    }

    function getSettings() {
        var defaults = {
            emiInterest: 5,
            emiTenures: "3,6,12"
        };

        try {
            var saved = JSON.parse(localStorage.getItem("de_settings"));

            if (saved) {
                defaults.emiInterest = Number(saved.emiInterest) || 5;
                defaults.emiTenures = saved.emiTenures || "3,6,12";
            }
        } catch (error) {}

        return defaults;
    }

    function categoryLook(category) {
        var name = String(category || "General").toLowerCase();
        var number = 0;

        for (var i = 0; i < name.length; i++) {
            number = (number * 31 + name.charCodeAt(i)) % 1000;
        }

        var colour = COLOURS[number % COLOURS.length];
        var icon = "fa-box";

        if (name.includes("furniture") || name.includes("sofa") || name.includes("bed")) {
            icon = "fa-couch";
        } else if (name.includes("tv") || name.includes("electronic")) {
            icon = "fa-tv";
        } else if (name.includes("fan") || name.includes("cool")) {
            icon = "fa-fan";
        } else if (name.includes("light") || name.includes("lamp")) {
            icon = "fa-lightbulb";
        } else if (name.includes("appliance")) {
            icon = "fa-blender";
        }

        return {
            dark: colour.dark,
            light: colour.light,
            icon: icon
        };
    }

    function findProduct(id) {
        return products.find(function (p) {
            return String(p.id) === String(id);
        }) || null;
    }

    function getSelectedBranch() {
        var id = el("branchSelect").value;

        return branches.find(function (b) {
            return String(b.id) === String(id);
        }) || null;
    }

    // =====================================
    // LOAD DATA
    // =====================================

    async function loadData() {
        try {
            var results = await Promise.all([
                apiRequest("/branches"),
                apiRequest("/stock"),
                apiRequest("/coupons"),
                apiRequest("/customers")
            ]);

            branches = results[0].branches || [];

            products = (results[1].stock || []).map(function (p) {
                return {
                    id: p.product_id,
                    name: p.product_name,
                    sku: p.product_code || "",
                    cat: p.category_name || "General",
                    price: Number(p.selling_price) || 0,
                    stock: Number(p.quantity) || 0,
                    branch_id: p.branch_id,
                    branch: p.branch_name || ""
                };
            });

            coupons = results[2].coupons || [];
            customers = results[3].customers || [];

            showBranches();
            populateEmiTenures();
            showCategoryButtons();
            showCustomerCard();
            refreshPage();

        } catch (error) {
            console.error(error);

            el("productList").innerHTML =
                '<div class="empty-list"><p>Could not load data. Please refresh the page.</p></div>';
        }
    }

    // =====================================
    // BRANCHES
    // =====================================

    function showBranches() {
        var html = '<option value="">Select branch</option>';

        branches.forEach(function (b) {
            if (b.status && b.status !== "Active") return;

            html += '<option value="' + b.id + '">' +
                safe(b.name) + '</option>';
        });

        el("branchSelect").innerHTML = html;

        var remembered = localStorage.getItem("newSaleBranch");

        if (remembered && branches.some(function (b) {
            return String(b.id) === String(remembered);
        })) {
            el("branchSelect").value = remembered;
        }
    }

    // =====================================
    // EMI TENURES
    // =====================================

    function populateEmiTenures() {
        var settings = getSettings();
        var html = "";

        settings.emiTenures.split(",").forEach(function (month) {
            month = month.trim();

            if (month) {
                html += '<option value="' + Number(month) + '">' +
                    month + ' Months</option>';
            }
        });

        el("emiMonths").innerHTML = html;
    }

    // =====================================
    // CATEGORY BUTTONS
    // =====================================

    function showCategoryButtons() {
        var names = ["All"];

        products.forEach(function (p) {
            if (names.indexOf(p.cat) === -1) {
                names.push(p.cat);
            }
        });

        el("categoryChips").innerHTML = names.map(function (name) {
            var colour = name === "All"
                ? "#14243a"
                : categoryLook(name).dark;

            return '<button type="button" class="chip ' +
                (name === selectedCategory ? "active" : "") +
                '" data-cat="' + safe(name) +
                '" style="--c:' + colour + '">' +
                safe(name) + '</button>';
        }).join("");
    }

    // =====================================
    // PRODUCTS
    // =====================================

    function showProducts() {
        var branchId = el("branchSelect").value;
        var search = el("productSearch").value.trim().toLowerCase();

        var html = "";
        var found = 0;

        products.forEach(function (p) {
            if (branchId && String(p.branch_id) !== String(branchId)) return;

            if (selectedCategory !== "All" && p.cat !== selectedCategory) return;

            var text = (p.name + " " + p.sku + " " + p.cat).toLowerCase();

            if (search && !text.includes(search)) return;

            found++;

            var look = categoryLook(p.cat);
            var inCart = cart[p.id] || 0;

            var stockClass = p.stock === 0
                ? "stock-out"
                : p.stock <= LOW_STOCK_LIMIT
                    ? "stock-low"
                    : "stock-ok";

            var stockText = p.stock === 0
                ? "Out of stock"
                : "Stock: " + p.stock;

            html +=
                '<div class="product-row" style="--c:' + look.dark +
                ';--light:' + look.light + '">' +

                    '<div class="p-icon"><i class="fa-solid ' + look.icon + '"></i></div>' +

                    '<div class="p-info"><h4>' + safe(p.name) + '</h4>' +

                        '<div class="p-meta">' +
                            '<span>' + safe(p.sku) + '</span>' +
                            '<span class="tag">' + safe(p.cat) + '</span>' +
                            '<span class="' + stockClass + '">' + stockText + '</span>' +
                        '</div>' +

                    '</div>' +

                    '<div class="p-price">' + money(p.price) + '</div>' +

                    '<button type="button" class="add-btn" data-add="' + p.id + '"' +
                    (p.stock <= inCart ? " disabled" : "") + '>Add</button>' +

                '</div>';
        });

        if (!found) {
            html = '<div class="empty-list"><p>No products found for this branch.</p></div>';
        }

        el("productList").innerHTML = html;
    }

    // =====================================
    // CALCULATE SALE
    // =====================================

    function calculate() {
        var items = [];
        var subtotal = 0;

        Object.keys(cart).forEach(function (id) {
            var p = findProduct(id);

            if (!p) return;

            var qty = cart[id];
            var lineTotal = p.price * qty;

            items.push({
                product: p,
                qty: qty,
                lineTotal: lineTotal
            });

            subtotal += lineTotal;
        });

        var couponAmount = 0;

        if (appliedCoupon) {
            var value = Number(appliedCoupon.discount_value) || 0;

            if (appliedCoupon.discount_type === "Percentage") {
                couponAmount = subtotal * value / 100;
            } else {
                couponAmount = value;
            }

            couponAmount = Math.min(couponAmount, subtotal);
        }

        var extraPct = Math.max(0, Math.min(100,
            Number(el("extraDiscount").value) || 0
        ));

        var extraAmount = (subtotal - couponAmount) * extraPct / 100;

        var total = Math.max(0, subtotal - couponAmount - extraAmount);

        var paid = paymentMode === "cash"
            ? total
            : Math.max(0, Number(el("paidNow").value) || 0);

        paid = Math.min(paid, total);

        var months = Number(el("emiMonths").value) || 3;

        var rate = paymentMode === "emi"
            ? Math.max(0, Number(el("emiRate").value) || 0)
            : 0;

        var interest = paymentMode === "emi"
            ? total * rate / 100
            : 0;

        var emiTotal = total + interest;

        var due = paymentMode === "emi"
            ? emiTotal - paid
            : 0;

        var monthly = paymentMode === "emi"
            ? due / months
            : 0;

        return {
            items: items,
            subtotal: subtotal,
            couponAmount: couponAmount,
            extraPct: extraPct,
            extraAmount: extraAmount,
            total: total,
            paid: paid,
            months: months,
            rate: rate,
            interest: interest,
            emiTotal: emiTotal,
            monthly: monthly,
            due: due
        };
    }

    // =====================================
    // CART
    // =====================================

    function showCart() {
        var result = calculate();
        var count = 0;

        result.items.forEach(function (item) {
            count += item.qty;
        });

        el("cartCount").textContent = count;

        if (el("statCart")) {
            el("statCart").textContent = count;
        }

        var html = "";

        if (!result.items.length) {
            html = '<div class="cart-empty">Click “Add” on a product to start the order.</div>';
        }

        result.items.forEach(function (item) {
            var p = item.product;

            html +=
                '<div class="cart-item">' +

                    '<div class="ci-info"><h5>' + safe(p.name) + '</h5>' +
                        '<span>' + money(p.price) + ' each</span></div>' +

                    '<div class="qty">' +
                        '<button type="button" data-minus="' + p.id + '">−</button>' +
                        '<b>' + item.qty + '</b>' +
                        '<button type="button" data-plus="' + p.id + '">+</button>' +
                    '</div>' +

                    '<div class="ci-total">' + money(item.lineTotal) + '</div>' +

                    '<button type="button" class="ci-remove" data-remove="' + p.id + '">' +
                        '<i class="fa-solid fa-trash"></i></button>' +

                '</div>';
        });

        el("cartItems").innerHTML = html;

        el("subTotal").textContent = money(result.subtotal);
        el("couponAmt").textContent = "- " + money(result.couponAmount);
        el("extraAmt").textContent = "- " + money(result.extraAmount);
        el("finalTotal").textContent = money(result.total);
        el("emiMonthly").textContent = money(result.monthly);
        el("dueAmt").textContent = money(result.due);

        if (paymentMode === "cash") {
            el("paidNow").value = result.total.toFixed(2);
        }

        el("completeSale").disabled = !result.items.length || saving;
    }

    // =====================================
    // STATISTICS
    // =====================================

    function showStats() {
        var available = 0;
        var low = 0;

        products.forEach(function (p) {
            if (p.stock > 0) {
                available++;

                if (p.stock <= LOW_STOCK_LIMIT) {
                    low++;
                }
            }
        });

        el("statProducts").textContent = available;
        el("statLow").textContent = low;
    }

    function refreshPage() {
        showProducts();
        showCart();
        showStats();
    }

    // =====================================
    // CUSTOMER SEARCH
    // =====================================

    function showCustomerResults() {
        var search = el("customerSearch").value.trim().toLowerCase();

        searchResults = customers.filter(function (c) {
            return (c.name + " " + c.phone).toLowerCase().includes(search);
        }).slice(0, 8);

        var html = "";

        if (!searchResults.length) {
            html = '<div class="result-empty">No customer found. Click “New customer” to add one.</div>';
        }

        searchResults.forEach(function (c, index) {
            html +=
                '<button type="button" class="result-item" data-pick="' + index + '">' +

                    '<span class="result-avatar">' +
                        safe(c.name.charAt(0).toUpperCase()) +
                    '</span>' +

                    '<span class="result-text"><b>' + safe(c.name) + '</b>' +
                        '<small>' + safe(c.phone) + '</small></span>' +

                '</button>';
        });

        el("customerResults").innerHTML = html;
        el("customerResults").classList.remove("hidden");
    }

    // =====================================
    // SELECTED CUSTOMER
    // =====================================

    function showCustomerCard() {
        if (!selectedCustomer) {
            el("customerCard").classList.add("hidden");
            el("customerSearchBox").classList.remove("hidden");
            return;
        }

        el("customerCard").innerHTML =
            '<span class="result-avatar big">' +
                safe(selectedCustomer.name.charAt(0).toUpperCase()) +
            '</span>' +

            '<div class="cc-info">' +
                '<b>' + safe(selectedCustomer.name) + '</b>' +

                '<span><i class="fa-solid fa-phone"></i> ' +
                    safe(selectedCustomer.phone) + '</span>' +

                '<span><i class="fa-solid fa-location-dot"></i> ' +
                    safe(selectedCustomer.address || "No address saved") + '</span>' +
            '</div>' +

            '<button type="button" class="cc-change" id="changeCustomer">Change</button>';

        el("customerCard").classList.remove("hidden");
        el("customerSearchBox").classList.add("hidden");
    }

    // =====================================
    // ADD PRODUCT TO CART
    // =====================================

    function addToCart(id) {
        var p = findProduct(id);

        if (p && (cart[id] || 0) < p.stock) {
            cart[id] = (cart[id] || 0) + 1;
        }

        refreshPage();
    }

    // =====================================
    // INVOICE
    // =====================================

    function showInvoice(sale, result, branch) {
        var invoiceNumber = sale.invoice_number || ("SALE-" + sale.id);

        var date = sale.sale_date
            ? new Date(sale.sale_date)
            : new Date();

        var html =
            '<div class="invoice-box-wrapper">' +

                '<div class="inv-top-header">' +

                    '<div><h2 style="margin:0;color:#14243a;font-size:18px;">Dhaka Electric & Furniture</h2>' +
                    '<p style="margin:4px 0 0;color:#555;font-size:12px;">Branch: <b>' +
                        safe(branch.name) + '</b></p></div>' +

                    '<div style="text-align:right"><span class="inv-badge-title">INVOICE</span>' +
                    '<p><b>' + safe(invoiceNumber) + '</b></p>' +
                    '<p>Date: ' + date.toLocaleDateString() + '</p></div>' +

                '</div>' +

                '<div class="inv-grid-box">' +

                    '<div class="inv-grid-col"><span class="inv-label">Customer Details</span>' +
                        '<p><b>' + safe(selectedCustomer.name) + '</b></p>' +
                        '<p>' + safe(selectedCustomer.phone) + '</p>' +
                        '<p>' + safe(selectedCustomer.address || "No address saved") + '</p>' +
                    '</div>' +

                    '<div class="inv-grid-col" style="text-align:right">' +
                        '<span class="inv-label">Payment Information</span>' +
                        '<p><b>Mode:</b> ' + paymentMode.toUpperCase() + '</p>' +

                        (paymentMode === "emi"
                            ? '<p>Tenure: <b>' + result.months + ' Months</b></p>' +
                              '<p>Interest: <b>' + result.rate + '%</b></p>'
                            : '') +

                    '</div>' +

                '</div>' +

                '<table class="invoice-items-table"><thead><tr>' +
                    '<th>Item Description</th><th>Qty</th>' +
                    '<th>Unit Price</th><th>Total</th>' +
                '</tr></thead><tbody>';

        result.items.forEach(function (item) {
            html +=
                '<tr>' +
                    '<td><b>' + safe(item.product.name) + '</b></td>' +
                    '<td style="text-align:center">' + item.qty + '</td>' +
                    '<td style="text-align:right">' + money(item.product.price) + '</td>' +
                    '<td style="text-align:right">' + money(item.lineTotal) + '</td>' +
                '</tr>';
        });

        html += '</tbody></table><div class="inv-summary-container"><div class="inv-summary-box">' +

            '<div class="inv-sum-row"><span>Subtotal</span><b>' +
                money(sale.subtotal) + '</b></div>';

        if (Number(sale.coupon_discount) > 0) {
            html +=
                '<div class="inv-sum-row"><span>Coupon Discount</span><b>- ' +
                    money(sale.coupon_discount) + '</b></div>';
        }

        if (Number(sale.extra_discount_amount) > 0) {
            html +=
                '<div class="inv-sum-row"><span>Extra Discount</span><b>- ' +
                    money(sale.extra_discount_amount) + '</b></div>';
        }

        html +=
            '<div class="inv-sum-row"><span>Final Total</span><b>' +
                money(sale.total_amount) + '</b></div>';

        if (paymentMode === "emi") {
            html +=
                '<div class="inv-sum-row"><span>EMI Interest</span><b>' +
                    money(sale.emi_interest_amount) + '</b></div>';
        }

        html +=
            '<div class="inv-sum-row"><span>Amount Paid</span><b>' +
                money(sale.paid_amount) + '</b></div>';

        if (paymentMode === "emi") {
            html +=
                '<div class="inv-sum-row"><span>Balance Due</span><b>' +
                    money(sale.due_amount) + '</b></div>' +

                '<div class="inv-sum-row"><span>Monthly Installment</span><b>' +
                    money(sale.monthly_installment) + '</b></div>';
        }

        html +=
            '</div></div><div class="inv-footer-note">' +
                '<p>Thank you for shopping with Dhaka Electric & Furniture!</p>' +
                '<p>This is a computer-generated invoice.</p>' +
            '</div></div>';

        el("invoicePrint").innerHTML = html;
        el("invoiceModal").classList.remove("hidden");
    }

    // =====================================
    // COMPLETE SALE
    // =====================================

    async function completeSale() {
        if (saving) return;

        var message = el("saleMsg");
        var result = calculate();
        var branch = getSelectedBranch();

        message.className = "sale-msg err";
        message.textContent = "";

        if (!branch) {
            message.textContent = "Select a branch.";
            return;
        }

        if (!selectedCustomer) {
            message.textContent = "Search and select a customer, or add a new one.";
            return;
        }

        // Validate selected customer's phone number
        var customerPhone = normalizePhone(selectedCustomer.phone);

        if (!isValidBangladeshPhone(customerPhone)) {
            message.textContent =
                "Customer has an invalid phone number. Please update the customer phone number.";
            return;
        }

        if (!result.items.length) {
            message.textContent = "Add at least one product.";
            return;
        }

        if (paymentMode === "emi" &&
            (Number(el("paidNow").value) < 0 ||
             Number(el("paidNow").value) > result.total)) {

            message.textContent = "Enter a valid down payment.";
            return;
        }

        if (paymentMode === "emi" && Number(el("paidNow").value) <= 0) {
            message.textContent = "Enter the EMI down payment.";
            return;
        }

        var payload = {
            branch_id: Number(branch.id),

            customer_name: selectedCustomer.name,
            customer_phone: customerPhone,
            customer_address: selectedCustomer.address || "",

            payment_type: paymentMode === "emi" ? "EMI" : "Cash",

            items: result.items.map(function (item) {
                return {
                    product_id: Number(item.product.id),
                    quantity: item.qty
                };
            }),

            coupon_code: appliedCoupon ? appliedCoupon.code : null,

            extra_discount_percent: result.extraPct,

            emi_interest_rate: paymentMode === "emi"
                ? result.rate
                : 0,

            paid_amount: paymentMode === "emi"
                ? result.paid
                : result.total,

            emi_months: paymentMode === "emi"
                ? result.months
                : null,

            payment_method: "Cash"
        };

        try {
            saving = true;

            el("completeSale").disabled = true;
            el("completeSale").textContent = "Processing...";

            var response = await apiRequest("/sales", "POST", payload);

            if (!response.success || !response.sale) {
                throw new Error(
                    response.message || "Sale could not be completed."
                );
            }

            message.className = "sale-msg ok";
            message.textContent = "Sale completed successfully.";

            showInvoice(response.sale, result, branch);

            cart = {};
            appliedCoupon = null;
            selectedCustomer = null;

            el("couponInput").value = "";
            el("extraDiscount").value = 0;
            el("paidNow").value = "";

            await loadData();

        } catch (error) {
            message.className = "sale-msg err";
            message.textContent = error.message || "Could not complete sale.";

        } finally {
            saving = false;

            el("completeSale").textContent = "Complete Sale";

            showCart();
        }
    }

    // =====================================
    // EVENT LISTENERS
    // =====================================

    function setupEvents() {

        // Branch selection
        el("branchSelect").addEventListener("change", function () {
            localStorage.setItem("newSaleBranch", this.value);
            showProducts();
        });

        // Product search
        el("productSearch").addEventListener("input", showProducts);

        // Category selection
        el("categoryChips").addEventListener("click", function (event) {
            var button = event.target.closest("[data-cat]");

            if (!button) return;

            selectedCategory = button.dataset.cat;

            showCategoryButtons();
            showProducts();
        });

        // Add product
        el("productList").addEventListener("click", function (event) {
            var button = event.target.closest("[data-add]");

            if (button) {
                addToCart(button.dataset.add);
            }
        });

        // Cart actions
        el("cartItems").addEventListener("click", function (event) {
            var plus = event.target.closest("[data-plus]");
            var minus = event.target.closest("[data-minus]");
            var remove = event.target.closest("[data-remove]");

            if (plus) {
                addToCart(plus.dataset.plus);
            }

            if (minus) {
                var id = minus.dataset.minus;

                cart[id] = (cart[id] || 0) - 1;

                if (cart[id] <= 0) {
                    delete cart[id];
                }

                refreshPage();
            }

            if (remove) {
                delete cart[remove.dataset.remove];
                refreshPage();
            }
        });

        // Clear cart
        el("clearCart").addEventListener("click", function () {
            cart = {};
            refreshPage();
        });

        // Customer search
        el("customerSearch").addEventListener("input", showCustomerResults);
        el("customerSearch").addEventListener("focus", showCustomerResults);

        // Select existing customer
        el("customerResults").addEventListener("click", function (event) {
            var button = event.target.closest("[data-pick]");

            if (!button) return;

            selectedCustomer = searchResults[Number(button.dataset.pick)];

            el("customerSearch").value = "";
            el("customerResults").classList.add("hidden");

            showCustomerCard();
        });

        // Change customer
        el("customerCard").addEventListener("click", function (event) {
            if (event.target.closest("#changeCustomer")) {
                selectedCustomer = null;

                showCustomerCard();

                el("customerSearch").focus();
            }
        });

        // Open new customer modal
        el("newCustomerBtn").addEventListener("click", function () {
            el("cName").value = "";
            el("cPhone").value = "";
            el("cAddress").value = "";
            el("cMsg").textContent = "";

            el("customerModal").classList.remove("hidden");
        });

        // Cancel new customer
        el("cCancel").addEventListener("click", function () {
            el("customerModal").classList.add("hidden");
        });

        // Save new customer
        el("cSave").addEventListener("click", async function () {
            var name = el("cName").value.trim();

            var phone = normalizePhone(
                el("cPhone").value
            );

            var address = el("cAddress").value.trim();

            if (!name || !phone) {
                el("cMsg").textContent =
                    "Enter customer name and phone number.";

                el("cMsg").className = "sale-msg err";
                return;
            }

            // Bangladesh mobile number validation
            if (!isValidBangladeshPhone(phone)) {
                el("cMsg").textContent =
                    "Invalid phone number. Enter a valid 11-digit Bangladesh mobile number (e.g. 01712345678).";

                el("cMsg").className = "sale-msg err";
                return;
            }

            try {
                var response = await apiRequest("/customers", "POST", {
                    name: name,
                    phone: phone,
                    address: address
                });

                var customer = response.customer;

                if (!customer) {
                    throw new Error(
                        response.message || "Customer could not be saved."
                    );
                }

                selectedCustomer = customer;

                if (!customers.some(function (c) {
                    return String(c.id) === String(customer.id);
                })) {
                    customers.push(customer);
                }

                showCustomerCard();

                el("customerModal").classList.add("hidden");

            } catch (error) {
                el("cMsg").textContent = error.message;
                el("cMsg").className = "sale-msg err";
            }
        });

        // Apply coupon
        el("applyCoupon").addEventListener("click", function () {
            var code = el("couponInput").value.trim().toUpperCase();
            var message = el("couponMsg");

            if (!code) {
                appliedCoupon = null;
                message.textContent = "";
                showCart();
                return;
            }

            var today = new Date().toISOString().slice(0, 10);

            var found = coupons.find(function (c) {
                return String(c.code).toUpperCase() === code &&
                    c.status === "Active" &&
                    (!c.start_date || today >= String(c.start_date).slice(0, 10)) &&
                    (!c.end_date || today <= String(c.end_date).slice(0, 10));
            });

            if (!found) {
                appliedCoupon = null;

                message.textContent = "This coupon is invalid or expired.";
                message.className = "hint err";

            } else {
                appliedCoupon = found;

                message.textContent = "Coupon " + found.code + " applied.";
                message.className = "hint ok";
            }

            showCart();
        });

        // Calculation fields
        ["extraDiscount", "paidNow", "emiMonths", "emiRate"].forEach(function (id) {
            el(id).addEventListener("input", showCart);
        });

        // Payment mode
        document.querySelectorAll(".pay-tab").forEach(function (tab) {
            tab.addEventListener("click", function () {
                paymentMode = this.dataset.mode;

                document.querySelectorAll(".pay-tab").forEach(function (item) {
                    item.classList.remove("active");
                });

                this.classList.add("active");

                if (paymentMode === "emi") {
                    el("emiBox").classList.remove("hidden");

                    el("paidLabel").textContent = "Down payment";
                    el("paidNow").readOnly = false;
                    el("paidNow").value = "";
                    el("paidNow").placeholder = "Enter down payment";

                    el("paidHint").textContent =
                        "Enter the down payment and EMI interest rate.";

                } else {
                    el("emiBox").classList.add("hidden");

                    el("paidLabel").textContent = "Amount received (full payment)";
                    el("paidNow").readOnly = true;
                    el("paidNow").placeholder = "";

                    el("paidHint").textContent =
                        "The full amount is recorded as paid.";
                }

                showCart();
            });
        });

        // Complete sale
        el("completeSale").addEventListener("click", completeSale);

        // Print invoice
        el("invoicePrintBtn").addEventListener("click", function () {
            window.print();
        });

        // Close invoice
        el("invoiceClose").addEventListener("click", function () {
            el("invoiceModal").classList.add("hidden");

            el("saleMsg").textContent = "";
            el("couponMsg").textContent = "";

            showCustomerCard();
            refreshPage();
        });

        // Logout
        if (el("logoutBtn")) {
            el("logoutBtn").addEventListener("click", function () {
                if (confirm("Do you want to log out?")) {
                    window.location.href = "../../index.html";
                }
            });
        }
    }

    // =====================================
    // PAGE INITIALIZATION
    // =====================================

    document.addEventListener("DOMContentLoaded", async function () {
        setupEvents();

        var settings = getSettings();

        el("emiRate").value = settings.emiInterest;

        await loadData();
    });

})();
