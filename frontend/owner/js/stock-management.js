
const LOW_STOCK = 5;

let branches = [];
let categories = [];
let products = [];
let stock = [];
let editItem = null;

const get = id => document.getElementById(id);

const money = n =>
    "৳ " + Number(n || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

function clean(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[c]);
}

function showMessage(message, error = false) {
    get("formMsg").textContent = message;
    get("formMsg").style.color = error ? "red" : "green";
}

function showCategoryMessage(message, error = false) {
    get("categoryMsg").textContent = message;
    get("categoryMsg").style.color = error ? "red" : "green";
}

function getTotals(list) {
    return {
        quantity: list.reduce(
            (sum, p) => sum + Number(p.quantity), 0
        ),

        value: list.reduce(
            (sum, p) =>
                sum + Number(p.quantity) * Number(p.selling_price), 0
        ),

        low: list.filter(p =>
            Number(p.quantity) <=
            Number(p.low_stock_limit ?? LOW_STOCK)
        ).length
    };
}


// =====================================
// LOAD DATABASE DATA
// =====================================

async function loadData() {
    try {
        const [
            branchData,
            categoryData,
            productData,
            stockData
        ] = await Promise.all([
            apiRequest("/branches"),
            apiRequest("/products/categories"),
            apiRequest("/products"),
            apiRequest("/stock")
        ]);

        branches = branchData.branches || [];
        categories = categoryData.categories || [];
        products = productData.products || [];
        stock = stockData.stock || [];

        fillBranches();
        fillCategories();
        showAll();

    } catch (error) {
        console.error(error);
        alert("Failed to load stock data: " + error.message);
    }
}


// =====================================
// RELOAD CATEGORIES ONLY
// =====================================

async function loadCategories(selectedId = null) {
    try {
        const response = await apiRequest("/products/categories");

        categories = response.categories || [];

        fillCategories();

        if (selectedId) {
            get("pCategory").value = String(selectedId);
        }

        return true;

    } catch (error) {
        console.error(error);
        showCategoryMessage(error.message, true);
        return false;
    }
}


// =====================================
// DROPDOWNS
// =====================================

function fillBranches() {
    const options = branches.map(b =>
        `<option value="${b.id}">${clean(b.name)}</option>`
    ).join("");

    get("branchFilter").innerHTML =
        `<option value="">All branches</option>${options}`;

    get("pBranch").innerHTML =
        `<option value="">Select branch</option>${options}`;
}

function fillCategories() {
    const options = categories
        .filter(c => c.status === "Active")
        .map(c =>
            `<option value="${c.id}">${clean(c.name)}</option>`
        ).join("");

    const currentFilter = get("categoryFilter").value;
    const currentCategory = get("pCategory").value;

    get("categoryFilter").innerHTML =
        `<option value="">All categories</option>${options}`;

    get("pCategory").innerHTML =
        `<option value="">Select category</option>${options}`;

    if (currentFilter) {
        get("categoryFilter").value = currentFilter;
    }

    if (currentCategory) {
        get("pCategory").value = currentCategory;
    }
}


// =====================================
// ADD NEW CATEGORY
// =====================================

function openCategoryForm() {
    get("categoryForm").classList.remove("hidden");

    get("newCategoryName").value = "";
    get("newCategoryDescription").value = "";

    showCategoryMessage("");

    get("newCategoryName").focus();
}

function closeCategoryForm() {
    get("categoryForm").classList.add("hidden");

    get("newCategoryName").value = "";
    get("newCategoryDescription").value = "";

    showCategoryMessage("");
}

async function saveCategory() {
    const name = get("newCategoryName").value.trim();

    const description =
        get("newCategoryDescription").value.trim();

    if (!name) {
        showCategoryMessage(
            "Please enter category name.",
            true
        );
        return;
    }

    const button = get("saveCategory");

    button.disabled = true;

    try {
        const response = await apiRequest(
            "/products/categories",
            "POST",
            {
                name,
                description
            }
        );

        // Reload category list from database.
        const loaded = await loadCategories(response.categoryId);

        if (!loaded) {
            throw new Error(
                "Category saved, but the category list could not be refreshed."
            );
        }

        closeCategoryForm();

        showMessage(
            "Category added successfully. Now complete the product information."
        );

    } catch (error) {
        console.error(error);
        showCategoryMessage(error.message, true);

    } finally {
        button.disabled = false;
    }
}


// =====================================
// STOCK SUMMARY
// =====================================

function showStats() {
    const branchId = get("branchFilter").value;

    const list = stock.filter(p =>
        !branchId || String(p.branch_id) === branchId
    );

    const totals = getTotals(list);

    get("statProducts").textContent =
        new Set(list.map(p => p.product_id)).size;

    get("statQty").textContent = totals.quantity;
    get("statLow").textContent = totals.low;
    get("statValue").textContent = money(totals.value);
}


// =====================================
// BRANCH CARDS
// =====================================

function showBranches() {
    get("branchSummary").innerHTML = branches.map(branch => {
        const list = stock.filter(p =>
            Number(p.branch_id) === Number(branch.id)
        );

        const totals = getTotals(list);

        const active = get("branchFilter").value == branch.id
            ? "active" : "";

        return `
            <button type="button"
                class="branch-card ${active}"
                onclick="selectBranch(${branch.id})">

                <span class="bc-name">
                    <i class="fa-solid fa-code-branch"></i>
                    ${clean(branch.name)}
                </span>

                <span class="bc-qty">${totals.quantity}</span>
                <span class="bc-label">Total quantity</span>

                <span class="bc-line first">
                    <span>Products</span>
                    <b>${list.length}</b>
                </span>

                <span class="bc-line">
                    <span>Low / out of stock</span>
                    <b>${totals.low}</b>
                </span>

                <span class="bc-line">
                    <span>Stock value</span>
                    <b>${money(totals.value)}</b>
                </span>
            </button>
        `;
    }).join("");
}


// =====================================
// STOCK TABLE
// =====================================

function showTable() {
    const branchId = get("branchFilter").value;
    const categoryId = get("categoryFilter").value;
    const search = get("stockSearch").value.trim().toLowerCase();

    const list = stock.filter(p => {
        const text =
            `${p.product_code} ${p.product_name} ${p.category_name}`
                .toLowerCase();

        return (!branchId ||
                String(p.branch_id) === branchId)

            && (!categoryId ||
                String(
                    products.find(x =>
                        Number(x.id) === Number(p.product_id)
                    )?.category_id
                ) === categoryId)

            && text.includes(search);
    });

    get("resultCount").textContent =
        `${list.length} record(s)`;

    if (!list.length) {
        get("stockBody").innerHTML = `
            <tr>
                <td colspan="8" class="empty-cell">
                    <b>No stock found</b>
                </td>
            </tr>
        `;

        get("stockFoot").innerHTML = "";
        return;
    }

    get("stockBody").innerHTML = list.map(p => {
        const quantity = Number(p.quantity);
        const price = Number(p.selling_price);

        const level = quantity === 0
            ? "out"
            : quantity <= Number(p.low_stock_limit ?? LOW_STOCK)
                ? "low"
                : "ok";

        return `
            <tr class="item">

                <td class="code">
                    ${clean(p.product_code)}
                </td>

                <td>
                    <b>${clean(p.product_name)}</b>
                </td>

                <td>
                    <span class="tag">
                        ${clean(p.category_name)}
                    </span>
                </td>

                <td>${clean(p.branch_name)}</td>

                <td class="r">
                    <span class="qty-badge ${level}">
                        ${quantity}
                    </span>
                </td>

                <td class="r">${money(price)}</td>

                <td class="r">
                    <b>${money(quantity * price)}</b>
                </td>

                <td class="c">
                    <button type="button"
                        class="icon-btn edit"
                        title="Edit"
                        onclick="openForm(${p.id})">

                        <i class="fa-solid fa-pen"></i>
                    </button>
                </td>

            </tr>
        `;
    }).join("");

    get("stockFoot").innerHTML = "";
}


function showAll() {
    showStats();
    showBranches();
    showTable();
}


function selectBranch(id) {
    const filter = get("branchFilter");

    filter.value = filter.value == id ? "" : id;

    showAll();
}


// =====================================
// OPEN ADD / EDIT FORM
// =====================================

function openForm(stockId = null) {
    editItem = stockId
        ? stock.find(p => Number(p.id) === Number(stockId))
        : null;

    get("productForm").reset();

    closeCategoryForm();
    showMessage("");

    get("modalTitle").textContent =
        editItem ? "Edit product / stock" : "Add product";

    get("pSave").textContent =
        editItem ? "Update product" : "Save product";

    if (editItem) {
        const product = products.find(p =>
            Number(p.id) === Number(editItem.product_id)
        );

        if (!product) {
            alert("Product information not found.");
            return;
        }

        get("pCode").value = product.product_code;
        get("pName").value = product.name;
        get("pCategory").value = product.category_id;
        get("pPurchasePrice").value = product.purchase_price;
        get("pPrice").value = product.selling_price;
        get("pQty").value = editItem.quantity;
        get("pBranch").value = editItem.branch_id;

        get("pBranch").disabled = true;

    } else {
        get("pBranch").disabled = false;
        get("pBranch").value =
            get("branchFilter").value || "";
    }

    showFormTotal();

    get("productModal").classList.remove("hidden");
}


function closeForm() {
    get("productModal").classList.add("hidden");
    get("pBranch").disabled = false;

    closeCategoryForm();
}


// =====================================
// TOTAL VALUE PREVIEW
// =====================================

function showFormTotal() {
    const quantity = Number(get("pQty").value);
    const price = Number(get("pPrice").value);

    get("pTotal").textContent =
        money(quantity * price);
}


// =====================================
// FIND EXISTING PRODUCT BY CODE
// =====================================

function fillFromCode() {
    if (editItem) return;

    const code =
        get("pCode").value.trim().toUpperCase();

    const product = products.find(p =>
        String(p.product_code).toUpperCase() === code
    );

    if (product) {
        get("pName").value = product.name;
        get("pCategory").value = product.category_id;
        get("pPurchasePrice").value = product.purchase_price;
        get("pPrice").value = product.selling_price;

        showMessage(
            "Existing product found. Stock will be added to selected branch."
        );

        showFormTotal();
    }
}


// =====================================
// SAVE PRODUCT / STOCK
// =====================================

async function saveProduct(event) {
    event.preventDefault();

    const code =
        get("pCode").value.trim().toUpperCase();

    const name =
        get("pName").value.trim();

    const categoryId =
        Number(get("pCategory").value);

    const purchasePrice =
        Number(get("pPurchasePrice").value);

    const sellingPrice =
        Number(get("pPrice").value);

    const quantity =
        Number(get("pQty").value);

    const branchId =
        Number(get("pBranch").value);

    if (!code || !name || !categoryId || !branchId) {
        showMessage(
            "Please fill in all required fields.",
            true
        );
        return;
    }

    if (
        get("pPurchasePrice").value === "" ||
        get("pPrice").value === "" ||
        get("pQty").value === "" ||
        !Number.isInteger(quantity) ||
        quantity < 0 ||
        !Number.isFinite(purchasePrice) ||
        !Number.isFinite(sellingPrice) ||
        purchasePrice < 0 ||
        sellingPrice < 0
    ) {
        showMessage(
            "Please enter valid prices and quantity.",
            true
        );
        return;
    }

    if (quantity === 0 && !editItem) {
        showMessage(
            "Initial stock quantity must be at least 1.",
            true
        );
        return;
    }

    const button = get("pSave");

    button.disabled = true;

    try {
        const productData = {
            category_id: categoryId,
            product_code: code,
            name,
            purchase_price: purchasePrice,
            selling_price: sellingPrice
        };

        if (editItem) {
            await apiRequest(
                `/products/${editItem.product_id}`,
                "PUT",
                productData
            );

            await apiRequest(
                `/stock/${editItem.id}`,
                "PUT",
                {
                    quantity,
                    low_stock_limit: editItem.low_stock_limit
                }
            );

        } else {
            let product = products.find(p =>
                String(p.product_code).toUpperCase() === code
            );

            if (product) {
                await apiRequest(
                    `/products/${product.id}`,
                    "PUT",
                    productData
                );

            } else {
                const result = await apiRequest(
                    "/products",
                    "POST",
                    productData
                );

                product = {
                    id: result.productId
                };
            }

            await apiRequest(
                "/stock",
                "POST",
                {
                    product_id: product.id,
                    branch_id: branchId,
                    quantity,
                    low_stock_limit: LOW_STOCK
                }
            );
        }

        closeForm();

        await loadData();

        alert("Stock saved successfully!");

    } catch (error) {
        console.error(error);
        showMessage(error.message, true);

    } finally {
        button.disabled = false;
    }
}


// =====================================
// LOGOUT
// =====================================

get("logoutBtn").onclick = () => {
    if (confirm("Are you sure you want to logout?")) {
        localStorage.removeItem("token");
        localStorage.removeItem("de_furniture_session");

        window.location.href = "../../index.html";
    }
};


// =====================================
// EVENTS
// =====================================

get("addProductBtn").onclick = () => openForm();

get("pCancel").onclick = closeForm;

get("productForm").onsubmit = saveProduct;

get("pCode").onchange = fillFromCode;

get("pQty").oninput = showFormTotal;
get("pPrice").oninput = showFormTotal;
get("pPurchasePrice").oninput = showFormTotal;

// Category events
get("addCategoryToggle").onclick = openCategoryForm;

get("cancelCategory").onclick = closeCategoryForm;

get("saveCategory").onclick = saveCategory;

get("newCategoryName").addEventListener("keydown", event => {
    if (event.key === "Enter") {
        event.preventDefault();
        saveCategory();
    }
});

get("branchFilter").onchange = showAll;

get("categoryFilter").onchange = showTable;

get("stockSearch").oninput = showTable;


// =====================================
// START
// =====================================

document.addEventListener("DOMContentLoaded", loadData);
