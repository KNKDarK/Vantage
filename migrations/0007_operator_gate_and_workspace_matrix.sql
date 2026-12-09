-- Local operator gate and durable workspace setup choices.

ALTER TABLE user_preferences ADD COLUMN operator_pin_salt TEXT;
ALTER TABLE user_preferences ADD COLUMN operator_pin_verifier TEXT;
ALTER TABLE workspace_profile ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE workspace_profile ADD COLUMN weekly_target_hours REAL NOT NULL DEFAULT 22;
ALTER TABLE workspace_profile ADD COLUMN energy_matrix TEXT NOT NULL DEFAULT '{}';
ALTER TABLE workspace_sites ADD COLUMN target_rate REAL NOT NULL DEFAULT 0;
