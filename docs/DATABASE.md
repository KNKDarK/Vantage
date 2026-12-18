# Vantage Database & Migrations

## Storage Location

- **Windows**: `%LOCALAPPDATA%\Vantage\vantage.db`
- **Linux / macOS**: `$XDG_DATA_HOME/Vantage/vantage.db` (fallback `~/.local/share/Vantage/vantage.db`)
- **Overrides (for testing/portable use)**: `VANTAGE_DATA_DIR` and `VANTAGE_LEGACY_DATA_DIR`.

Supporting folders inside `%LOCALAPPDATA%\Vantage\`:
- `backups/`: Timestamped SQLite backups (`vantage-backup-<ts>.db` and `pre-restore-<ts>.db`).
- `exports/`: Structured JSON (`vantage-export-<ts>.json`) and CSV (`vantage-csv-<ts>/`) exports.

## Export Contract

Rust and Python share one JSON contract: `app`, `schemaVersion` (currently `2` for the export contract), UTC ISO-8601 `exportedAt`, `preferences`, `operatorState`, `workspaceProfile`, `workspaceSites`, `appMeta`, `platforms`, `workSessions`, `payouts`, `pipelineLogs`, `dailyTargets`, `weeklySchedule`, `notes`, and `todos`. All fields use camelCase and both runtimes export the same complete table set. CSV exports write the same 13 tables (`platforms`, `work_sessions`, `payouts`, `pipeline_logs`, `daily_targets`, `weekly_schedule`, `notes`, `todos`, `operator_state`, `user_preferences`, `workspace_profile`, `workspace_sites`, `app_meta`) with identical column headers and RFC-4180 CRLF endings.

`weekly_schedule.share_pct` (exported as `sharePct`) stores each category's share of the week, not each day's share. Rust recomputes it transactionally with largest-remainder rounding after any `block_mins` or `category` edit; `load_week` derives category `target_pct` from summed category minutes. The 7-day modal computes each card's day percentage from the live total weekly minutes instead of reading `share_pct`.

Since migration `0009_money_minor_units`, monetary values are stored and exported as exact integer minor units: USD in cents (`amount_usd_cents` / `amountUsdCents`), INR in paise (`settled_inr_paise` / `settledInrPaise`), and workspace targets in minor units of the selected workspace currency (`target_rate_minor` / `targetRateMinor`, `monthly_earnings_target_minor` / `monthlyEarningsTargetMinor`). The UI reads the exact integer IPC fields (`totalUsdCents`, `usdCentsPerHr`, `blendedInrPaisePerHr`, and so on) and formats them without float rate math; legacy decimal fields such as `totalUsd` are derived-only compatibility values. Inputs must be plain decimal strings with at most two fractional digits; scientific notation, signs, NaN and Infinity are rejected.

Ledger/preference currency is constrained to `USD` or `INR` by migration `0004`. `workspace_profile.currency` also accepts `EUR` as a workspace display-only budget currency; it does not change the ledger currency. **There is no implicit FX conversion:** USD and INR amounts are stored, aggregated and exported separately. `'EUR'` only labels a workspace budget; it never converts USD/INR ledger values.
- `config.json`: Optional local AI and repository configuration.

## Concurrency & Pragmas

Both Rust (`db::open`) and Python (`me.get_db`) open SQLite with:
- `PRAGMA journal_mode=WAL;`
- `PRAGMA synchronous=NORMAL;`
- `PRAGMA busy_timeout=5000;`
- `PRAGMA foreign_keys=ON;`
- `PRAGMA temp_store=MEMORY;`

## Migration Framework

`migrations/*.sql` is the single source of truth:
- `0001_baseline.sql`: Core tables (`platforms`, `work_sessions`, `payouts`, `pipeline_logs`, `daily_targets`, `notes`), `notes_fts` (FTS5 virtual table + insert/delete/update triggers), and default platform/target rows.
- `0002_platform_blocker.sql`: Adds `platforms.blocker`.
- `0003_platform_rates_and_schedule.sql`: Creates `platform_rates` view, `weekly_schedule` table (Mon–Sun defaults), `app_meta` table, and `freelance`/`bugbounty` platform rows.
- `0004_todos_rewards_and_preferences.sql`: Creates `todos`, `operator_state` (XP, `visit_days`, debrief state, `localstorage_migrated`), and `user_preferences` (`currency`, `timezone`, `sound_enabled`).
- `0005_onboarding_preferences.sql`: Adds onboarding and preference fields to `user_preferences` (`theme`, `week_start_day`, `productivity_goal_hours`, `preferred_categories`, `preferred_platforms`, `onboarding_completed`), creates `workspace_profile` and `workspace_sites`, and marks existing databases with data as onboarded.
- `0006_onboarding_profile_and_goals.sql`: Adds profile, notification, focus-session and goal fields (`display_name`, `language`, `country`, `date_format`, `notification_enabled`, `focus_session_mins`, `monthly_earnings_target`).
- `0007_operator_gate_and_workspace_matrix.sql`: Recreates the workspace tables if missing, adds `operator_pin_salt` and `operator_pin_verifier`, and adds workspace matrix fields (`currency`, `weekly_target_hours`, `energy_matrix`, `target_rate`).
- `0008_query_indexes.sql`: Adds indexes for session dates, platform lookups, payout dates, pipeline dates, note type and date, and workspace site role. Read-side only; no data changes.
- `0009_money_minor_units.sql`: Rebuilds `payouts`, `user_preferences`, and `workspace_sites` with integer minor-unit columns (`amount_usd_cents`, `settled_inr_paise`, `monthly_earnings_target_minor`, `target_rate_minor`), recreates their indexes, and recreates `platform_rates` with integer half-up hourly rates. Legacy `REAL` amounts convert with `CAST(ROUND(col * 100.0) AS INTEGER)` and NULL stays NULL.

Applied versions are tracked in `schema_migrations`. Pre-migration legacy databases (`%LOCALAPPDATA%\me\me.db`) are inspected and baselined at version 1 or 2 without replaying `0001_baseline.sql`; unrecognised databases are refused untouched.

## Backup & Safe Restoration

- **Backup**: Uses SQLite's online backup API (`rusqlite::backup::Backup` in Rust, `sqlite3.Connection.backup` in Python) so live `-wal`/`-shm` writes are included consistently, then verifies `PRAGMA integrity_check = ok` and matching row counts.
- **Restore**: Validates the candidate backup (`PRAGMA integrity_check = ok` + required Vantage tables), creates a `pre-restore-<ts>.db` safety backup of the live database, migrates the staged copy to the latest schema version, clears stale WAL sidecars, and atomically swaps the database into place.
