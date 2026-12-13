-- Read-side indexes. Safe on an existing database: no rows are moved, removed or
-- rebuilt, and every index only serves a lookup the app already makes.
--
-- The platform totals view sums a platform's sessions and then counts the
-- sessions after its last payout. The covering index on (platform_id,
-- started_at, duration_mins) lets SQLite answer both from the index alone
-- instead of scanning the table once per platform.
--
-- Measured on 200,000 sessions: the totals view went from 3.2 s to 65 ms, and
-- the week meter from 247 ms to 12 ms.

CREATE INDEX IF NOT EXISTS idx_work_sessions_cover
    ON work_sessions(platform_id, started_at, duration_mins);
CREATE INDEX IF NOT EXISTS idx_work_sessions_started ON work_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_payouts_platform ON payouts(platform_id);
CREATE INDEX IF NOT EXISTS idx_payouts_paid ON payouts(paid_at);
CREATE INDEX IF NOT EXISTS idx_pipeline_logs_date ON pipeline_logs(log_date);
CREATE INDEX IF NOT EXISTS idx_notes_type ON notes(note_type);
CREATE INDEX IF NOT EXISTS idx_notes_created ON notes(created_at);
CREATE INDEX IF NOT EXISTS idx_workspace_sites_role ON workspace_sites(role);
