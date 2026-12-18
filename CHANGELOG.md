# Changelog

All notable changes to Vantage are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.2] - 2026-12-18

### Added
- Migration `0009_money_minor_units.sql` stores all monetary amounts as exact integer minor units: USD in cents and INR in paise. Legacy `REAL` values convert once with `CAST(ROUND(col * 100.0) AS INTEGER)` and keep `NULL` values. There is no implicit FX conversion; `EUR` is display-only on `workspace_profile` and never converts USD/INR ledger money.
- Export contract `schemaVersion: 2` uses camelCase fields and exact integer money values. CSV export now includes all 13 tables (`platforms`, `work_sessions`, `payouts`, `pipeline_logs`, `daily_targets`, `weekly_schedule`, `notes`, `todos`, `operator_state`, `user_preferences`, `workspace_profile`, `workspace_sites`, `app_meta`) with identical headers, RFC-4180 CRLF endings, and spreadsheet formula guards.
- Hardening for data safety and AI use: cross-process `vantage.lock` locking for the GUI and CLI; atomic restore/reset with startup recovery; IPC path confinement and atomic replace for backups and exports; loopback-only AI HTTP by default with redirect blocking, timeouts, a 1 MiB response cap, `--host` argument guards, CPU-safe defaults, and Windows Job Object/Python process cleanup.
- Hardening for desktop and interface safety: WebView navigation and popup guards, Markdown HTTP(S)-only link policy, and raw HTML disabled. Backend PIN checks now require the current PIN to change or disable an existing PIN; destructive resets use single-use confirmation tokens and write a pre-reset safety backup. The optional PIN is a UI lock only and does not encrypt `vantage.db`.
- Hardening for data integrity and diagnostics: FTS5 tokenizer parity and escaped `LIKE` fallback; IANA timezone boundaries; trimmed `VANTAGE_DATA_DIR` and `VANTAGE_LEGACY_DATA_DIR`; absolute PowerShell and git resolution; local `llama_server_bin` checks; serialized WebView profile copy and locked legacy import; crash-log redaction of panic payloads and user-profile paths; bounded `llama-server` stderr diagnostics.
- Vantage detects the GPU when it starts the local AI. It reads the real video memory size from the display driver, because the Windows summary value stops at about 4 GB and hides a bigger card. With 2 GB or more of video memory, and a model that fits, it adds `--n-gpu-layers 99` so the model runs on the GPU. On this PC that changed the reply speed from 8.4 to 31.6 tokens per second. A smaller or missing GPU stays on the CPU, and the AI error text now says which case applies. A `--n-gpu-layers` value in `llama_extra_args` still wins.
- **Phase 1 — Public Usability & First-Run Initialization**:
  - Automatic `%LOCALAPPDATA%\Vantage\vantage.db` initialization and `config.json` creation.
  - Shared `migrations/*.sql` framework used by both Rust (`src-tauri/src/db.rs`) and Python (`me.py`).
  - Safe one-time legacy import from `%LOCALAPPDATA%\me\me.db` using SQLite's online backup API with conflict preservation.
  - Soft-failing optional `llama-server` integration so all core features work without AI or Python.
- **Phase 2 — Data Reliability**:
  - WAL-safe SQLite backup, integrity validation (`PRAGMA integrity_check`), and safe restoration with pre-restore safety backups.
  - Structured JSON export and RFC-4180 CSV exports for the full 13-table dataset.
  - Persistent SQLite storage for todos, XP/streak/debrief state, and currency (`USD`/`INR`) + timezone preferences (`migrations/0004_todos_rewards_and_preferences.sql`).
  - Idempotent one-time `localStorage` migration into SQLite without resetting user progress.
  - Python CLI commands (`validate`, `backup`, `export`, `prefs`, `todos`) and Data Vault & Preferences UI modal.
- **Phase 3 — Open-Source Readiness**:
  - Architecture, database, privacy, security, contributing, and dependency license audit documentation.
  - Hardened `.gitignore` and `config.example.json`.

### Changed
- Faster reads on a long history. Migration 0008 adds indexes for sessions, payouts, notes, pipeline dates and site roles. On 200,000 sessions the platform totals view drops from 3.2 s to about 65 ms, and the week meter from 247 ms to 12 ms. No feature is removed.
- The evening review reads one day of sessions with a date range instead of a text match, so it uses the new date index.
- Python `load_config()` now rejects malformed `config.json` or a non-object JSON value with an explicit error that names `config.json`. It does not overwrite or delete the file. Rust config writes already preserve unknown fields and reject corrupt JSON. `me.py paths` still works because it does not read config.

### Fixed
- The week plan follows the tracks picked in workspace setup. It rebuilds only when the chosen tracks change, so manual edits to a day text survive a settings save. The week bars now follow the plan's tracks, including Dev, Learning and General.
- A database that applied 0005 before it created `workspace_profile` and `workspace_sites` starts again instead of failing on migration 0007.

## [0.2.0] - 2026-12-11

### Added
- Onboarding flow, operator login gate, and the workspace setup matrix.
- Local PIN gate helpers (UI lock only; the PIN does not encrypt or password-protect `vantage.db`) and workspace visibility preferences.
- Crash reports in `%LOCALAPPDATA%\Vantage\logs\` so users can attach evidence to an issue without telemetry.
- ESLint coverage for `src`, `tests` and `vite.config.ts`, with React hooks rules.
- Dependency audit job in CI, weekly Dependabot updates, and `cargo clippy` in both workflows.
- Config regression tests: version agreement, CSP directives, bundle targets, publisher metadata and README images.
- Issue templates, pull request template, and a Code of Conduct.
- `RELEASING.md` release checklist.

### Changed
- App identifier is now `com.knkdark.vantage`; the data folder is unchanged.
- Upgrade from 0.1.0 installs in place: the MSI upgrade code is pinned to the 0.1.0 value, and the NSIS setup keeps the same product name.
- Installers are named `0.2.0`, list `KNKDarK` as the publisher, and bundle only MSI and NSIS.
- README now covers install, checksums, the unsigned installer warning and the lack of automatic updates.

### Fixed
- The first 0.2.0 start copies the 0.1.0 webview storage from `%LOCALAPPDATA%\com.me.vantage\`. Todos, XP and preferences reach SQLite, and the upgrade does not look like a new install.
- Clippy findings in the Rust backend (sort key, string replace, redundant closure, test setup).
- Crash reports stop at 20 files, so a repeating panic cannot fill the disk.
- If the 0.1.0 webview copy fails, the import retries on the next start instead of marking itself done with an empty payload.
- The release workflow fails when the pushed tag does not match the version in `package.json`.
- Dependency advisories: `rusqlite` 0.32 → 0.44 (`libsqlite3-sys` 0.39) and `serde_json` 1.0.154 → 1.0.157. `cargo audit` now reports no vulnerabilities.
