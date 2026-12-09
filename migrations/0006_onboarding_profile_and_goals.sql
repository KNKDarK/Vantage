-- Extended onboarding profile, notification, focus-session and goal fields.
-- Safe as a one-time migration; existing users keep their current values.

ALTER TABLE user_preferences ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE user_preferences ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE user_preferences ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE user_preferences ADD COLUMN date_format TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE user_preferences ADD COLUMN notification_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE user_preferences ADD COLUMN focus_session_mins INTEGER NOT NULL DEFAULT 25;
ALTER TABLE user_preferences ADD COLUMN monthly_earnings_target REAL NOT NULL DEFAULT 0;
