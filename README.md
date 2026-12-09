# Vantage

Vantage is a local-first Windows productivity and earnings tracker for independent workers (freelancing, AI-training platforms, job applications, bug-bounty learning, work sessions, payouts in USD/INR, todos, and optional local AI reviews).

It combines a **React + TypeScript** UI, a **Rust + Tauri v2** desktop backend, a shared **SQLite** database (`vantage.db`), and an optional **Python companion CLI** (`me.py`).

## Screenshots

<img src="screenshots/board-default.png" alt="Vantage dashboard with the focus timer, weekly allocation, pipeline counters, platform board, payout totals, notes and not-finished work" width="880">

*Main dashboard: focus timer, weekly allocation, pipeline counters, platform board, earnings ledger, notes and unfinished work.*

<img src="screenshots/week-expanded2.png" alt="Week plan panel with a focus topic, block minutes and percentage for each day of the week" width="880">

*Week plan: set the focus topic and block minutes for each day of the week.*

## Key Features

- **Core desktop & CLI workflows**: 7-day weekly planning, focus timer, work-session logging, platform board & blockers, pipeline counters, USD/INR payout tracking, and FTS5-searchable notes/timeline.
- **Data reliability**: WAL-safe SQLite backups, integrity validation (`PRAGMA integrity_check`), safe restoration with pre-restore safety backups, structured JSON export, and RFC-4180 CSV exports.
- **Persistent state & preferences**: SQLite-backed todos, XP/level/streak rewards, weekly debriefs, currency (`USD`/`INR`), and timezone preferences (with automatic one-time migration from `localStorage`).
- **Offline & zero-dependency runtime**: No Python, database setup, cloud account, or AI model is required to run the Windows desktop app.

## First Run & Data Storage

Launching the desktop app automatically:
1. Creates `%LOCALAPPDATA%\Vantage\` (or `$XDG_DATA_HOME/Vantage/` on Linux/macOS).
2. Imports `%LOCALAPPDATA%\me\me.db` and `config.json` once if present (using SQLite's online backup API, leaving the original untouched).
3. Creates `vantage.db` and applies all pending migrations in `migrations/`.
4. Writes a default `config.json` with local AI disabled (`llama_server_bin` and `model_path` empty).

| Artifact | Default Windows Path |
| --- | --- |
| Data directory | `%LOCALAPPDATA%\Vantage\` |
| SQLite database | `%LOCALAPPDATA%\Vantage\vantage.db` |
| Configuration | `%LOCALAPPDATA%\Vantage\config.json` |
| Backups | `%LOCALAPPDATA%\Vantage\backups\` |
| Exports | `%LOCALAPPDATA%\Vantage\exports\` |

Override paths for testing or portable setups with `VANTAGE_DATA_DIR` and `VANTAGE_LEGACY_DATA_DIR`.

## Development

### Prerequisites

- Node.js 22+ and npm
- Rust (`cargo`, `rustc`) and Tauri v2 Windows prerequisites (MSVC + WebView2)
- Python 3.10+ (optional, for `me.py` CLI and Python tests)

### Commands

```powershell
# Install frontend dependencies
npm install

# Run the desktop app in development mode
npm run tauri dev

# Build production frontend & Tauri Windows installers (.msi / .exe)
npm run build
npm run tauri build
```

### Verification & Tests

```powershell
# Frontend unit tests (Node test runner)
npm test

# TypeScript check + Vite bundle
npm run build

# Rust backend & integration tests
cargo test --manifest-path src-tauri/Cargo.toml

# Python CLI & migration tests
python -m unittest discover -s tests -v
```

## Python Companion CLI (`me.py`)

`me.py` operates on the exact same `vantage.db` and `migrations/*.sql` schema:

```powershell
python me.py status
python me.py paths
python me.py validate
python me.py backup
python me.py export --format json
python me.py export --format csv
python me.py prefs --currency INR --timezone Asia/Kolkata
python me.py todos list
```

## Optional Local AI Setup

AI features (Evening Digest and Sunday Weekly Debrief) are completely optional. To enable them:
1. Copy `config.example.json` to `%LOCALAPPDATA%\Vantage\config.json` (or edit the auto-created `config.json`).
2. Set `llama_server_bin` to your local `llama-server.exe` path and `model_path` to a local `.gguf` model.
3. By default, Vantage only contacts `http://127.0.0.1:8080`. When no server or model is configured, all non-AI features continue working normally.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database & Migrations](docs/DATABASE.md)
- [Privacy & Data Ownership](docs/PRIVACY.md)
- [Dependency License Audit](docs/LICENSE_AUDIT.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## License

Vantage is released under the [MIT License](LICENSE). The dependency check is in the [Dependency License Audit](docs/LICENSE_AUDIT.md).
