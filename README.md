# Dhaka Electric & Furniture: backend

Node.js + Express + SQLite. Your existing HTML/CSS/JS pages stay as they are and are served from the `frontend/` folder.

## 1. Folder layout

```
dhaka-electric-furniture/
├── backend/              <- this backend (server, database, routes)
├── frontend/             <- PUT YOUR EXISTING FILES HERE
│   ├── api.js            <- provided (fetch helper)
│   ├── index.html, dashboard.html, style.css, dashboard.css, script.js, dashboard.js
│   └── pages/            <- all your nav pages
├── package.json
└── .gitignore
```

## 2. Run it

```
npm install
npm start
```
Open http://localhost:3000. The database file (`backend/database/data.db`) is created on first start with 3 default branches and the settings from your settings.js.

`npm test` starts a throwaway server and checks about 50 flows (login, roles, stock, sales, discount approval, EMI, deactivation).

## 3. Owner login (set it before you submit)

Edit `backend/config.js` (or use environment variables):
`OWNER.email`, `OWNER.password`, `OWNER.phone`. The default is `owner@dhakaelectric.com` / `Owner@12345`.
The password is stored hashed. The owner changes it later from the Profile page (`POST /api/auth/change-password`).
Employees log in with **Employee ID + password only**. Their branch comes from their account.

## 4. API

Everything except `/api/auth/login` needs a login. "Owner" = owner only.

| Area | Endpoint | Who |
|---|---|---|
| Login | `POST /api/auth/login` `{role:"owner"|"employee", identifier, password}` | all |
| | `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/change-password` | logged in |
| | `PUT /api/auth/profile` `{name, phone}` | Owner |
| Branches | `GET /api/branches` (employee: own branch only) | logged in |
| | `POST /api/branches`, `PUT /api/branches/:code` | Owner |
| Employees | `GET/POST /api/employees`, `PUT /api/employees/:id`, `PATCH /api/employees/:id/status` | Owner |
| Stock | `GET /api/stock?branch=` (employee: own branch) | logged in |
| | `POST /api/stock` (add product or add quantity; employee: own branch, cannot change price) | logged in |
| | `PUT /api/stock/:id`, `DELETE /api/stock/:id`, `POST /api/stock/transfer`, `GET /api/stock/log` | Owner |
| Customers | `GET /api/customers?q=`, `POST /api/customers` | logged in |
| Sales | `POST /api/sales`, `GET /api/sales?branch=&from=&to=&mode=`, `GET /api/sales/dues`, `GET /api/sales/:id` | logged in (employee: own branch) |
| Payments | `GET /api/payments`, `POST /api/payments` `{saleId, amount, method}` | logged in (employee: own branch) |
| Approvals | `POST /api/approvals` (send a request) | Employee |
| | `GET /api/approvals?status=` (employee sees own) | logged in |
| | `PATCH /api/approvals/:id/decision` `{decision:"Approved"|"Rejected", comment}`, `GET /api/approvals/pending-count` | Owner |
| Settings | `GET /api/settings` (all), `PUT /api/settings` (Owner) | |
| Coupons | `GET /api/coupons`, `POST/PATCH/DELETE /api/coupons` (Owner) | |
| Dashboards | `GET /api/dashboard` (Owner), `GET /api/dashboard/employee` (Employee) | |
| Reports | `GET /api/reports/summary?branch=&from=&to=` | logged in |

## 5. How the rules work

- **Prices and stock come from the database**, never from the browser. A sale checks the stock and lowers it in one step. If anything fails, nothing is saved.
- **Employees can only see and sell for their own branch.** The server reads the branch from the login, not from the request.
- **Discount above the limit:** the sale is refused with `needsApproval: true`. The employee sends `POST /api/approvals` with `{type:"Discount Approval", details, payload:{extraDiscountPct}}`. After the owner approves, the employee repeats the sale with `approvalId`. The approval works once, for that employee, up to the approved percentage.
- **Return / exchange:** the employee sends `POST /api/approvals` with `{type:"Return / Exchange", reference:"SALE-...", details:"customer, product, reason"}`. The owner approves or rejects it and adjusts stock by hand in Stock Management (or the employee contacts the owner by phone).
- **EMI:** the interest rate comes from Settings. Employees cannot change it, and with "Strict EMI mode" on, coupons and extra discounts are removed from EMI sales.
- A deactivated employee is locked out on their very next request.
- 5 wrong login attempts lock that login for 10 minutes.

## 6. Connecting your pages (replace localStorage)

Add `<script src="../api.js"></script>` before the page script. Then:

| Your page | Replace | With |
|---|---|---|
| script.js (login) | the owner/employee check against localStorage | `await API.post('/api/auth/login', {role, identifier, password})` then go to `dashboard.html` |
| every protected page | `localStorage.getItem("de_furniture_session")` | `const user = await Session.require('Owner')` |
| every logout button | `window.location.href = "../index.html"` | `Session.logout()` |
| employees.js | `employees` array | `API.get('/api/employees')`, `API.post(...)`, `API.put('/api/employees/'+id, ...)`, `API.patch('/api/employees/'+id+'/status')` |
| branches.js | `branches` array | `API.get('/api/branches')` etc. Renaming no longer needs the manual cascade code |
| stock-management.js | `stockProducts` | `API.get('/api/stock')`, `API.post('/api/stock', p)`, `API.put('/api/stock/'+p.id, p)`, `API.delete(...)` |
| new-sale.js | `loadList("sales")`, saving the sale and lowering stock | `API.post('/api/sales', {branch, customer, paymentMode, items:[{code, qty}], couponCode, extraDiscountPct, paid, emiMonths, emiRate, approvalId})`. The response is the saved sale for your invoice |
| sales-payments.js | `sales`, `payments` lists | `API.get('/api/sales')`, `API.get('/api/payments')` (same field names, including `soldByName` and `soldByRole`) |
| approvals.js | `approvalRequests` | `API.get('/api/approvals')`, `API.patch('/api/approvals/'+id+'/decision', {decision, comment})` |
| settings.js | `de_settings` | `API.get('/api/settings')`, `API.put('/api/settings', {...})` |
| dashboard.js | `getLocalData(...)` | `API.get('/api/dashboard')` |
| profile.js | `ownerAccounts` | `Session.require` for the owner, `PUT /api/auth/profile`, `POST /api/auth/change-password`. The "Owner Management" section and forgot-password are not used (single owner) |

## 7. Bugs found in the current frontend (fix while connecting)

1. approvals.js reads `loggedInUser`, but login saves `de_furniture_session`. Use `Session.require()`.
2. Role spelling differs ("employee" vs "Employee"). The server always returns `"Owner"` or `"Employee"`.
3. The dashboard counts the `approvals` key but the Approvals page saves `approvalRequests`. Both now use `/api/approvals`.
4. new-sale.js does not save who made the sale. The server saves `soldByName` and `soldByRole` itself.
5. Employee passwords are no longer shown on the Employees cards (they are stored hashed and never sent back).
