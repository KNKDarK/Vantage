-- Store every monetary amount as integer minor units. USD uses cents, INR uses
-- paise, and workspace targets use minor units of the selected workspace currency.

DROP VIEW IF EXISTS platform_rates;

CREATE TABLE payouts_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform_id TEXT REFERENCES platforms(id),
    paid_at TEXT NOT NULL,
    amount_usd_cents INTEGER NOT NULL,
    settled_inr_paise INTEGER
);
INSERT INTO payouts_new (id, platform_id, paid_at, amount_usd_cents, settled_inr_paise)
SELECT id, platform_id, paid_at,
       CAST(ROUND(amount_usd * 100.0) AS INTEGER),
       CASE WHEN settled_inr IS NULL THEN NULL
            ELSE CAST(ROUND(settled_inr * 100.0) AS INTEGER) END
FROM payouts;
DROP TABLE payouts;
ALTER TABLE payouts_new RENAME TO payouts;
CREATE INDEX IF NOT EXISTS idx_payouts_platform ON payouts(platform_id);
CREATE INDEX IF NOT EXISTS idx_payouts_paid ON payouts(paid_at);

CREATE TABLE user_preferences_new (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'INR')),
    timezone TEXT NOT NULL DEFAULT 'local',
    sound_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    theme TEXT NOT NULL DEFAULT 'tactical-dark',
    week_start_day TEXT NOT NULL DEFAULT 'mon',
    productivity_goal_hours REAL NOT NULL DEFAULT 4.0,
    preferred_categories TEXT NOT NULL DEFAULT '[]',
    preferred_platforms TEXT NOT NULL DEFAULT '[]',
    onboarding_completed INTEGER NOT NULL DEFAULT 0,
    display_name TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'en',
    country TEXT NOT NULL DEFAULT '',
    date_format TEXT NOT NULL DEFAULT 'auto',
    notification_enabled INTEGER NOT NULL DEFAULT 1,
    focus_session_mins INTEGER NOT NULL DEFAULT 25,
    monthly_earnings_target_minor INTEGER NOT NULL DEFAULT 0,
    operator_pin_salt TEXT,
    operator_pin_verifier TEXT
);
INSERT INTO user_preferences_new (
    id, currency, timezone, sound_enabled, updated_at, theme, week_start_day,
    productivity_goal_hours, preferred_categories, preferred_platforms,
    onboarding_completed, display_name, language, country, date_format,
    notification_enabled, focus_session_mins, monthly_earnings_target_minor,
    operator_pin_salt, operator_pin_verifier
)
SELECT id, currency, timezone, sound_enabled, updated_at, theme, week_start_day,
       productivity_goal_hours, preferred_categories, preferred_platforms,
       onboarding_completed, display_name, language, country, date_format,
       notification_enabled, focus_session_mins,
       CAST(ROUND(monthly_earnings_target * 100.0) AS INTEGER),
       operator_pin_salt, operator_pin_verifier
FROM user_preferences;
DROP TABLE user_preferences;
ALTER TABLE user_preferences_new RENAME TO user_preferences;

CREATE TABLE workspace_sites_new (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    category TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'work' CHECK (role IN ('work', 'learn', 'distraction')),
    board INTEGER NOT NULL DEFAULT 0,
    custom INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    target_rate_minor INTEGER NOT NULL DEFAULT 0
);
INSERT INTO workspace_sites_new (
    id, name, url, category, role, board, custom, created_at, target_rate_minor
)
SELECT id, name, url, category, role, board, custom, created_at,
       CAST(ROUND(target_rate * 100.0) AS INTEGER)
FROM workspace_sites;
DROP TABLE workspace_sites;
ALTER TABLE workspace_sites_new RENAME TO workspace_sites;
CREATE INDEX IF NOT EXISTS idx_workspace_sites_role ON workspace_sites(role);

CREATE VIEW platform_rates AS
WITH sess AS (
    SELECT platform_id, COALESCE(SUM(duration_mins), 0) AS total_mins
    FROM work_sessions GROUP BY platform_id
), pay AS (
    SELECT platform_id,
           COALESCE(SUM(amount_usd_cents), 0) AS total_usd_cents,
           COALESCE(SUM(settled_inr_paise), 0) AS total_inr_paise,
           MAX(paid_at) AS last_paid_at
    FROM payouts GROUP BY platform_id
)
SELECT p.id AS platform_id, p.status, p.last_checked_at, p.next_action, p.blocker,
       COALESCE(s.total_mins, 0) AS total_mins,
       COALESCE(pay.total_usd_cents, 0) AS total_usd_cents,
       COALESCE(pay.total_inr_paise, 0) AS total_inr_paise,
       CASE WHEN COALESCE(s.total_mins, 0) > 0
            THEN (COALESCE(pay.total_usd_cents, 0) * 60 + s.total_mins / 2) / s.total_mins
            ELSE 0 END AS usd_cents_per_hr,
       CASE WHEN COALESCE(s.total_mins, 0) > 0
            THEN (COALESCE(pay.total_inr_paise, 0) * 60 + s.total_mins / 2) / s.total_mins
            ELSE 0 END AS inr_paise_per_hr,
       COALESCE((SELECT SUM(ws.duration_mins) FROM work_sessions ws
                 WHERE ws.platform_id = p.id
                   AND (pay.last_paid_at IS NULL OR ws.started_at > pay.last_paid_at)), 0)
           AS unbilled_mins
FROM platforms p
LEFT JOIN sess s ON s.platform_id = p.id
LEFT JOIN pay ON pay.platform_id = p.id;
