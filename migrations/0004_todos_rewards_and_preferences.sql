-- Persistent todos, operator reward state, and user preferences.
--
-- Moves UI state that previously lived only in WebView localStorage into
-- SQLite so backups, restores, exports, and multi-client access preserve it.

CREATE TABLE IF NOT EXISTS todos (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    priority TEXT NOT NULL DEFAULT 'med' CHECK (priority IN ('low', 'med', 'high')),
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS operator_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    xp INTEGER NOT NULL DEFAULT 0,
    visit_days TEXT NOT NULL DEFAULT '[]',
    debrief_reason TEXT NOT NULL DEFAULT '',
    debrief_result TEXT,
    localstorage_migrated INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO operator_state (id) VALUES (1);

CREATE TABLE IF NOT EXISTS user_preferences (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'INR')),
    timezone TEXT NOT NULL DEFAULT 'local',
    sound_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO user_preferences (id) VALUES (1);
