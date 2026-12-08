# Vantage

Local-first Windows productivity and earnings tracker: React + TypeScript UI, a
Rust/Tauri desktop shell, SQLite storage and a Python companion CLI (`me.py`).
Both clients work on the same database.

## First run

Installing and launching the desktop app is enough. On first launch the backend

1. creates the data folder,
2. imports an existing `%LOCALAPPDATA%\me\me.db` once (see below),
3. creates `vantage.db` and applies every pending migration,
4. writes `config.json` with local-AI fields left empty.

No Python, database setup or AI server is required for the dashboard, planning,
platform tracking, work logging, payouts or notes.

## Where data lives

| What | Path |
| --- | --- |
| Data folder | `%LOCALAPPDATA%\Vantage\` |
| Database | `%LOCALAPPDATA%\Vantage\vantage.db` |
| Config | `%LOCALAPPDATA%\Vantage\config.json` |
| Legacy folder (read once) | `%LOCALAPPDATA%\me\` |

`me.py paths` prints the exact paths in use and the schema version. On
non-Windows systems the same layout is used under `$XDG_DATA_HOME` (or
`~/.local/share`). The folder is resolved from the OS data directory, never from
the working directory.

`VANTAGE_DATA_DIR` and `VANTAGE_LEGACY_DATA_DIR` override the two folders; the
test suites use them to point both clients at temporary directories.

## Migrations

`migrations/*.sql` is the single source of truth. Rust embeds the files at
compile time; Python reads them from disk. Applied versions are recorded in the
`schema_migrations` table, each migration runs in a transaction, and the Rust
test suite fails if the embedded copies drift from the files.

Databases created before migrations existed have no history table, so they are
*inspected* first: the legacy schema is baselined at the version it already
satisfies (`platforms.blocker` marks version 2) and only later migrations run.
An unrecognised database is refused untouched rather than overwritten.

## Importing `%LOCALAPPDATA%\me`

When `vantage.db` does not exist and `%LOCALAPPDATA%\me\me.db` does, the legacy
database is copied with SQLite's online backup API (so live `-wal`/`-shm` data is
included), upgraded, and verified (integrity check plus row counts) before the
import is recorded in `app_meta`. A backup is written next to the original as
`me.db.backup-<timestamp>`; the original database and `config.json` are never
modified or deleted.

If both database locations exist, neither is merged or replaced: the app keeps
using the new one and reports the conflict.

## Local AI (optional)

AI features (evening digest, weekly debrief) call a local `llama-server` at
`http://127.0.0.1:8080`. Set `llama_server_bin`, `model_path` (and optionally
`llama_url`, `llama_health_url`, `llama_extra_args`, `git_repos`) in
`config.json` to let Vantage launch it on demand. Nothing is downloaded and no
cloud credentials are used. When the server, executable or model file is
missing, only the AI command reports why; every other feature and CLI command
keeps working.

## Development

```bash
npm install
npm run tauri dev          # desktop app (initialises the database itself)

npm test                   # frontend unit tests
npm run build              # typecheck + bundle

cd src-tauri && cargo test --lib

PYTHONPATH=. py -3 tests/test_me.py
py -3 me.py status         # CLI on the same database
```
