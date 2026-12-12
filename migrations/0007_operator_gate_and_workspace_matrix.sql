-- Local operator gate and durable workspace setup choices.

-- A development build applied 0005 before it created the workspace tables.
-- Recreate both in their 0005 shape so the ALTERs below always find them.
CREATE TABLE IF NOT EXISTS workspace_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    focus_areas TEXT NOT NULL DEFAULT '[]',
    onboarded_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspace_sites (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    category TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'work' CHECK (role IN ('work', 'learn', 'distraction')),
    board INTEGER NOT NULL DEFAULT 0,
    custom INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE user_preferences ADD COLUMN operator_pin_salt TEXT;
ALTER TABLE user_preferences ADD COLUMN operator_pin_verifier TEXT;
ALTER TABLE workspace_profile ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE workspace_profile ADD COLUMN weekly_target_hours REAL NOT NULL DEFAULT 22;
ALTER TABLE workspace_profile ADD COLUMN energy_matrix TEXT NOT NULL DEFAULT '{}';
ALTER TABLE workspace_sites ADD COLUMN target_rate REAL NOT NULL DEFAULT 0;
