-- Optional agreed rate-card fields on platforms: agreed rate amount, currency,
-- unit (hourly or per task) and payment/retainer notes. All columns are
-- nullable so existing platform rows remain valid.
--
-- Compatible with both Rust embedded migrations (include_str ../../migrations/...)
-- and Python discovered migrations from the migrations/ directory.

ALTER TABLE platforms ADD COLUMN agreed_rate_currency TEXT CHECK (agreed_rate_currency IS NULL OR agreed_rate_currency IN ('USD', 'INR'));
ALTER TABLE platforms ADD COLUMN agreed_rate_amount REAL CHECK (agreed_rate_amount IS NULL OR agreed_rate_amount > 0);
ALTER TABLE platforms ADD COLUMN agreed_rate_unit TEXT CHECK (agreed_rate_unit IS NULL OR agreed_rate_unit IN ('hr', 'task'));
ALTER TABLE platforms ADD COLUMN rate_card_notes TEXT;
