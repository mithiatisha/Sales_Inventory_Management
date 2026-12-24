CREATE TABLE IF NOT EXISTS branches (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  code    TEXT NOT NULL UNIQUE,
  name    TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  status  TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Deactive'))
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  role          TEXT NOT NULL CHECK (role IN ('Owner','Employee')),
  code          TEXT NOT NULL UNIQUE,          -- employee ID (EMP-01) or OWNER-001
  name          TEXT NOT NULL,
  email         TEXT UNIQUE,                   -- owner logs in with email
  phone         TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  branch_id     INTEGER REFERENCES branches(id) ON UPDATE CASCADE,
  status        TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Deactive')),
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

/* One row per product per branch (same shape as your stockProducts list) */
CREATE TABLE IF NOT EXISTS stock_items (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON UPDATE CASCADE,
  code      TEXT NOT NULL,
  name      TEXT NOT NULL,
  category  TEXT NOT NULL,
  quantity  INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  price     REAL NOT NULL CHECK (price > 0),
  UNIQUE (branch_id, code)
);

CREATE TABLE IF NOT EXISTS stock_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  branch_id  INTEGER NOT NULL REFERENCES branches(id) ON UPDATE CASCADE,
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  qty_change INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id),
  user_name  TEXT,
  user_role  TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL,
  phone   TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS coupons (
  code   TEXT PRIMARY KEY,
  pct    REAL NOT NULL CHECK (pct > 0 AND pct <= 100),
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sales (
  id                   TEXT PRIMARY KEY,           -- SALE-<timestamp>
  branch_id            INTEGER NOT NULL REFERENCES branches(id) ON UPDATE CASCADE,
  seller_id            INTEGER NOT NULL REFERENCES users(id),
  seller_name          TEXT NOT NULL,
  seller_role          TEXT NOT NULL,
  customer             TEXT NOT NULL,
  phone                TEXT NOT NULL,
  address              TEXT NOT NULL DEFAULT '',
  payment_mode         TEXT NOT NULL CHECK (payment_mode IN ('cash','emi')),
  subtotal             REAL NOT NULL,
  coupon_code          TEXT NOT NULL DEFAULT '',
  coupon_discount      REAL NOT NULL DEFAULT 0,
  extra_discount_pct   REAL NOT NULL DEFAULT 0,
  extra_discount_amt   REAL NOT NULL DEFAULT 0,
  total                REAL NOT NULL,
  paid                 REAL NOT NULL,
  due                  REAL NOT NULL DEFAULT 0,
  emi_months           INTEGER NOT NULL DEFAULT 0,
  emi_rate             REAL NOT NULL DEFAULT 0,
  emi_total            REAL NOT NULL DEFAULT 0,
  monthly_installment  REAL NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sale_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id    TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  price      REAL NOT NULL,
  qty        INTEGER NOT NULL,
  line_total REAL NOT NULL
);

/* Installment payments received after the sale */
CREATE TABLE IF NOT EXISTS payments (
  id               TEXT PRIMARY KEY,               -- PAY-<timestamp>
  sale_id          TEXT NOT NULL REFERENCES sales(id),
  amount           REAL NOT NULL CHECK (amount > 0),
  method           TEXT NOT NULL DEFAULT 'Cash',
  received_by_name TEXT NOT NULL,
  received_by_role TEXT NOT NULL,
  created_at       TEXT NOT NULL
);

/* Discount approvals, return/exchange requests, and any other employee request */
CREATE TABLE IF NOT EXISTS approvals (
  id            TEXT PRIMARY KEY,                  -- REQ-<timestamp>
  type          TEXT NOT NULL,
  employee_id   INTEGER NOT NULL REFERENCES users(id),
  employee_name TEXT NOT NULL,
  branch_id     INTEGER NOT NULL REFERENCES branches(id) ON UPDATE CASCADE,
  status        TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
  reference     TEXT NOT NULL DEFAULT '',
  details       TEXT NOT NULL DEFAULT '',
  payload       TEXT NOT NULL DEFAULT '{}',
  owner_comment TEXT NOT NULL DEFAULT '',
  reviewed_by   TEXT,
  reviewed_at   TEXT,
  used_sale_id  TEXT,
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sales_branch ON sales(branch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_branch ON stock_items(branch_id);
CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status);
