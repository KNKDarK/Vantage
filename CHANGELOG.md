# Changelog

All notable changes to Vantage are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Phase 1 — Public Usability & First-Run Initialization**:
  - Automatic `%LOCALAPPDATA%\Vantage\vantage.db` initialization and `config.json` creation.
  - Shared `migrations/*.sql` framework used by both Rust (`src-tauri/src/db.rs`) and Python (`me.py`).
  - Safe one-time legacy import from `%LOCALAPPDATA%\me\me.db` using SQLite's online backup API with conflict preservation.
  - Soft-failing optional `llama-server` integration so all core features work without AI or Python.
- **Phase 2 — Data Reliability**:
  - WAL-safe SQLite backup, integrity validation (`PRAGMA integrity_check`), and safe restoration with pre-restore safety backups.
  - Structured JSON export and RFC-4180 CSV exports (`platforms`, `work_sessions`, `payouts`, `pipeline_logs`, `notes`, `todos`).
  - Persistent SQLite storage for todos, XP/streak/debrief state, and currency (`USD`/`INR`) + timezone preferences (`migrations/0004_todos_rewards_and_preferences.sql`).
  - Idempotent one-time `localStorage` migration into SQLite without resetting user progress.
  - Python CLI commands (`validate`, `backup`, `export`, `prefs`, `todos`) and Data Vault & Preferences UI modal.
- **Phase 3 — Open-Source Readiness**:
  - Architecture, database, privacy, security, contributing, and dependency license audit documentation.
  - Hardened `.gitignore` and `config.example.json`.
