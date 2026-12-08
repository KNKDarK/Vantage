# Vantage Architecture

Vantage is a local-first Windows desktop application built with **React + TypeScript** on the frontend, **Rust + Tauri v2** on the desktop backend, **SQLite** for local persistence, and an optional **Python companion CLI** (`me.py`) that operates on the same database.

## System Overview

```text
+-----------------------------------+       +-----------------------------------+
|      React + TypeScript UI        |       |       Python Companion CLI        |
|  src/App.tsx, src/components/*    |       |              me.py                |
+-----------------+-----------------+       +-----------------+-----------------+
                  | Tauri IPC (invoke)                        | sqlite3 (WAL)
                  v                                           |
+-----------------------------------+                         |
|      Rust / Tauri v2 Backend      |                         |
|   src-tauri/src/lib.rs & db.rs    |                         |
+-----------------+-----------------+                         |
                  | rusqlite (bundled SQLite + FTS5, WAL)     |
                  v                                           v
+-------------------------------------------------------------------------------+
|               %LOCALAPPDATA%\Vantage\vantage.db (SQLite + WAL)                |
|        Single source of truth schema: migrations/0001..0004_*.sql             |
+-------------------------------------------------------------------------------+
                  |
                  +---> Optional: local llama-server (http://127.0.0.1:8080)
```

## Components

- **Frontend (`src/`)**:
  - `src/App.tsx`: Top-level state, dashboard hydration, one-time `localStorage` -> SQLite migration, XP/level/streak tracking, and keyboard shortcuts.
  - `src/components/CommandBar.tsx`: Focus sprint timer, XP/rank HUD, quick modal triggers, and Vault & Prefs trigger.
  - `src/components/TodayBlock.tsx`: 7-day weekly timetable and time-share meter.
  - `src/components/PipelineStrip.tsx`: Daily pipeline counters (`applications`, `proposals`, `replies`).
  - `src/components/PlatformBoard.tsx` & `NotFinished.tsx`: Platform status, blockers, next actions, and hourly rate tracking.
  - `src/components/TodoList.tsx`: Persistent sprint quests/todos and Sunday AI weekly debrief panel.
  - `src/components/NotesTimeline.tsx`: Searchable FTS5 activity timeline and evening digest view.
  - `src/components/DataVaultModal.tsx`: Backup, restore, integrity validation, JSON/CSV export, and currency/timezone preferences.
- **Desktop Backend (`src-tauri/src/`)**:
  - `main.rs`: Windows entry point calling `vantage_lib::run()`.
  - `db.rs`: Data directory resolution, shared SQL migration runner, legacy `%LOCALAPPDATA%\me\me.db` import, WAL-safe backup, integrity validation, and safe atomic restoration.
  - `lib.rs`: Tauri IPC commands, dashboard aggregation, exports, preferences, todos/rewards persistence, and optional `llama-server` integration.
- **Companion CLI (`me.py`)**:
  - Shares `migrations/*.sql` and `%LOCALAPPDATA%\Vantage\vantage.db` with the desktop app using matching WAL + `busy_timeout=5000` pragmas.
