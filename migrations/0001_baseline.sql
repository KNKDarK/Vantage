-- Vantage schema, baseline (version 1).
--
-- This is the original personal schema that `me.py` used to create, now
-- expressed as the first shared migration so Rust and Python agree on it.
-- Every statement is idempotent, but legacy databases are *baselined* rather
-- than replaying this file, so existing personal data is never re-seeded.
--
-- `platforms.blocker` arrives in migration 2, `platform_rates`,
-- `weekly_schedule` and `app_meta` in migration 3.

CREATE TABLE IF NOT EXISTS platforms (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    last_checked_at TEXT,
    next_action TEXT
);

CREATE TABLE IF NOT EXISTS work_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform_id TEXT REFERENCES platforms(id),
    started_at TEXT NOT NULL,
    duration_mins INTEGER NOT NULL,
    focus_mode INTEGER DEFAULT 0,
    notes TEXT
);

CREATE TABLE IF NOT EXISTS payouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform_id TEXT REFERENCES platforms(id),
    paid_at TEXT NOT NULL,
    amount_usd REAL NOT NULL,
    settled_inr REAL
);

CREATE TABLE IF NOT EXISTS pipeline_logs (
    log_date TEXT NOT NULL,
    metric TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (log_date, metric)
);

CREATE TABLE IF NOT EXISTS daily_targets (
    metric TEXT PRIMARY KEY,
    target INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    note_type TEXT NOT NULL,
    source TEXT NOT NULL,
    platform_id TEXT,
    session_id INTEGER,
    title TEXT NOT NULL,
    body_md TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
    title,
    body_md,
    content='notes',
    content_rowid='id'
);

CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
    INSERT INTO notes_fts(rowid, title, body_md) VALUES (new.id, new.title, new.body_md);
END;

CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
    INSERT INTO notes_fts(notes_fts, rowid, title, body_md) VALUES ('delete', old.id, old.title, old.body_md);
END;

CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE ON notes BEGIN
    INSERT INTO notes_fts(notes_fts, rowid, title, body_md) VALUES ('delete', old.id, old.title, old.body_md);
    INSERT INTO notes_fts(rowid, title, body_md) VALUES (new.id, new.title, new.body_md);
END;

INSERT OR IGNORE INTO platforms (id, status, next_action) VALUES
    ('mindrift', 'pending', 'Check onboarding & qualification status'),
    ('outlier', 'pending', 'Check project queue & rubrics'),
    ('dataannotation', 'pending', 'Check starter assessments'),
    ('handshake', 'pending', 'Filter AI & SWE roles');

INSERT OR IGNORE INTO daily_targets (metric, target) VALUES
    ('proposals', 5),
    ('applications', 15),
    ('replies', 2);
