-- Monthly earnings goals (one row per YYYY-MM) and recurring bills used to
-- compare fixed monthly costs against earned payouts.
--
-- Compatible with both Rust embedded migrations (include_str ../../migrations/...)
-- and Python discovered migrations from the migrations/ directory.

CREATE TABLE IF NOT EXISTS earnings_goals (
    month TEXT PRIMARY KEY,
    target_amount REAL NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recurring_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL CHECK (currency IN ('INR', 'USD')),
    due_day INTEGER CHECK (due_day IS NULL OR (due_day BETWEEN 1 AND 31)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);
