-- Onboarding and workspace preference fields.
-- Extends user_preferences with onboarding/profile settings. Safe as a one-time migration.
--
-- Existing users (with any historical data) are not forced through onboarding: any
-- database that already holds real work gets onboarding_completed = 1.

ALTER TABLE user_preferences ADD COLUMN theme TEXT NOT NULL DEFAULT 'tactical-dark';
ALTER TABLE user_preferences ADD COLUMN week_start_day TEXT NOT NULL DEFAULT 'mon';
ALTER TABLE user_preferences ADD COLUMN productivity_goal_hours REAL NOT NULL DEFAULT 4.0;
ALTER TABLE user_preferences ADD COLUMN preferred_categories TEXT NOT NULL DEFAULT '[]';
ALTER TABLE user_preferences ADD COLUMN preferred_platforms TEXT NOT NULL DEFAULT '[]';
ALTER TABLE user_preferences ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0;

UPDATE user_preferences
SET onboarding_completed = 1, updated_at = datetime('now')
WHERE id = 1
  AND onboarding_completed = 0
  AND (
    EXISTS (SELECT 1 FROM work_sessions LIMIT 1)
    OR EXISTS (SELECT 1 FROM payouts LIMIT 1)
    OR EXISTS (SELECT 1 FROM pipeline_logs WHERE count > 0 LIMIT 1)
    OR EXISTS (SELECT 1 FROM notes LIMIT 1)
    OR EXISTS (SELECT 1 FROM todos LIMIT 1)
  );

-- First-run "Let's get started" workspace setup.
--
-- workspace_profile: single row; onboarded_at NULL means the setup page shows.
-- workspace_sites:   sites the user picked (catalog or custom) and their role.
--
-- Databases that already hold real work are marked onboarded so existing users
-- are not pushed through setup again.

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
