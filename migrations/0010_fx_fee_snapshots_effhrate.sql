-- Add FX fee snapshot columns to payouts table and expose the effective
-- hourly rate (net INR per tracked hour) in platform_rates.
--
-- gross_amount: optional override of the payout amount (minor units), falls back to amount_usd_cents when NULL
-- fee_amount: fee in minor units (default 0)
-- fx_rate: USD-to-INR conversion rate snapshot at payout time (nullable)
-- net_inr: net INR received after fees & FX (nullable, in paise)
--
-- Compatible with both Rust embedded migrations (include_str ../../migrations/...)
-- and Python discovered migrations from the migrations/ directory.
-- Idempotency is provided by the migration version tracking; each column is only added once.

ALTER TABLE payouts ADD COLUMN gross_amount INTEGER;
ALTER TABLE payouts ADD COLUMN fee_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payouts ADD COLUMN fx_rate REAL;
ALTER TABLE payouts ADD COLUMN net_inr INTEGER;

-- Backfill existing rows: gross_amount = amount_usd_cents (when NULL/absent).
UPDATE payouts
SET gross_amount = amount_usd_cents
WHERE gross_amount IS NULL;

-- Effective Hourly Rate joins logged work sessions with net payouts per
-- platform. Net INR prefers net_inr and falls back to settled_inr_paise for
-- payouts recorded before the snapshot columns existed. Rates are rounded
-- half-up once in integer paise.
DROP VIEW IF EXISTS platform_rates;
CREATE VIEW platform_rates AS
WITH sess AS (
    SELECT platform_id, COALESCE(SUM(duration_mins), 0) AS total_mins
    FROM work_sessions GROUP BY platform_id
), pay AS (
    SELECT platform_id,
           COALESCE(SUM(amount_usd_cents), 0) AS total_usd_cents,
           COALESCE(SUM(settled_inr_paise), 0) AS total_inr_paise,
           COALESCE(SUM(COALESCE(net_inr, settled_inr_paise, 0)), 0) AS total_net_inr_paise,
           MAX(paid_at) AS last_paid_at
    FROM payouts GROUP BY platform_id
)
SELECT p.id AS platform_id, p.status, p.last_checked_at, p.next_action, p.blocker,
       COALESCE(s.total_mins, 0) AS total_mins,
       COALESCE(pay.total_usd_cents, 0) AS total_usd_cents,
       COALESCE(pay.total_inr_paise, 0) AS total_inr_paise,
       COALESCE(pay.total_net_inr_paise, 0) AS total_net_inr_paise,
       CASE WHEN COALESCE(s.total_mins, 0) > 0
            THEN (COALESCE(pay.total_usd_cents, 0) * 60 + s.total_mins / 2) / s.total_mins
            ELSE 0 END AS usd_cents_per_hr,
       CASE WHEN COALESCE(s.total_mins, 0) > 0
            THEN (COALESCE(pay.total_inr_paise, 0) * 60 + s.total_mins / 2) / s.total_mins
            ELSE 0 END AS inr_paise_per_hr,
       CASE WHEN COALESCE(s.total_mins, 0) > 0
            THEN (COALESCE(pay.total_net_inr_paise, 0) * 60 + s.total_mins / 2) / s.total_mins
            ELSE 0 END AS effective_inr_paise_per_hr,
       COALESCE((SELECT SUM(ws.duration_mins) FROM work_sessions ws
                 WHERE ws.platform_id = p.id
                   AND (pay.last_paid_at IS NULL OR ws.started_at > pay.last_paid_at)), 0)
           AS unbilled_mins
FROM platforms p
LEFT JOIN sess s ON s.platform_id = p.id
LEFT JOIN pay ON pay.platform_id = p.id;
