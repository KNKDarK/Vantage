-- Views, the weekly timetable and small app metadata.
--
-- Everything here is idempotent so it can also run against a legacy personal
-- database that was baselined at version 1 or 2: existing rows (including
-- inline edits to the timetable) survive because of INSERT OR IGNORE.

DROP VIEW IF EXISTS platform_rates;
CREATE VIEW platform_rates AS
WITH sess AS (
    SELECT platform_id, COALESCE(SUM(duration_mins), 0) AS total_mins
    FROM work_sessions
    GROUP BY platform_id
),
pay AS (
    SELECT
        platform_id,
        COALESCE(SUM(amount_usd), 0.0) AS total_usd,
        COALESCE(SUM(settled_inr), 0.0) AS total_inr,
        MAX(paid_at) AS last_paid_at
    FROM payouts
    GROUP BY platform_id
)
SELECT
    p.id AS platform_id,
    p.status,
    p.last_checked_at,
    p.next_action,
    p.blocker,
    COALESCE(s.total_mins, 0) AS total_mins,
    COALESCE(pay.total_usd, 0.0) AS total_usd,
    COALESCE(pay.total_inr, 0.0) AS total_inr,
    CASE WHEN COALESCE(s.total_mins, 0) > 0
        THEN ROUND(COALESCE(pay.total_usd, 0.0) / (s.total_mins / 60.0), 2)
        ELSE 0.0 END AS usd_per_hr,
    CASE WHEN COALESCE(s.total_mins, 0) > 0
        THEN ROUND(COALESCE(pay.total_inr, 0.0) / (s.total_mins / 60.0), 2)
        ELSE 0.0 END AS inr_per_hr,
    COALESCE((
        SELECT SUM(ws.duration_mins)
        FROM work_sessions ws
        WHERE ws.platform_id = p.id
          AND (pay.last_paid_at IS NULL OR ws.started_at > pay.last_paid_at)
    ), 0) AS unbilled_mins
FROM platforms p
LEFT JOIN sess s ON s.platform_id = p.id
LEFT JOIN pay ON pay.platform_id = p.id;

CREATE TABLE IF NOT EXISTS weekly_schedule (
    day_idx INTEGER PRIMARY KEY,
    day_name TEXT NOT NULL,
    category TEXT NOT NULL,
    block_mins INTEGER NOT NULL,
    share_pct INTEGER NOT NULL,
    focus_plan TEXT NOT NULL,
    suggested_platforms TEXT NOT NULL DEFAULT '[]',
    app_target INTEGER NOT NULL DEFAULT 0,
    proposal_target INTEGER NOT NULL DEFAULT 0
);

-- Mon..Sun starter timetable. INSERT OR IGNORE keeps any existing edits.
INSERT OR IGNORE INTO weekly_schedule
    (day_idx, day_name, category, block_mins, share_pct, focus_plan, suggested_platforms, app_target, proposal_target)
VALUES
    (0, 'Mon', 'ai_training', 120, 25, 'Focused work block (set your own plan).', '[]', 0, 0),
    (1, 'Tue', 'freelancing', 120, 25, 'Focused work block (set your own plan).', '[]', 0, 0),
    (2, 'Wed', 'job_applying', 120, 20, 'Focused work block (set your own plan).', '[]', 0, 0),
    (3, 'Thu', 'freelancing', 120, 15, 'Focused work block (set your own plan).', '[]', 0, 0),
    (4, 'Fri', 'ai_training', 120, 10, 'Focused work block (set your own plan).', '[]', 0, 0),
    (5, 'Sat', 'bug_bounty', 60, 3, 'Learning or practice block (set your own plan).', '[]', 0, 0),
    (6, 'Sun', 'review', 30, 2, 'Weekly review and planning.', '[]', 0, 0);

-- Small key/value store used to record data imports (e.g. the legacy me.db).
CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
