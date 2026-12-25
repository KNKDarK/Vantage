# Vantage

[![CI](https://github.com/KNKDarK/Vantage/actions/workflows/ci.yml/badge.svg)](https://github.com/KNKDarK/Vantage/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/KNKDarK/Vantage)](https://github.com/KNKDarK/Vantage/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Vantage is a local-first Windows productivity and earnings tracker for independent workers (freelancing, AI-training platforms, job applications, bug-bounty learning, work sessions, payouts in USD/INR, todos, and optional local AI reviews).

It combines a **React + TypeScript** UI, a **Rust + Tauri v2** desktop backend, a shared **SQLite** database (`vantage.db`), and an optional **Python companion CLI** (`me.py`).

## Install

Download the latest installer from the [releases page](https://github.com/KNKDarK/Vantage/releases/latest).

| File | What it is |
| --- | --- |
| `Vantage_<version>_x64_en-US.msi` | Windows Installer package |
| `Vantage_<version>_x64-setup.exe` | NSIS setup executable |
| `SHA256SUMS.txt` | SHA-256 checksums for both files |

Check the checksum before you run the file:

```powershell
Get-FileHash .\Vantage_0.2.3_x64-setup.exe -Algorithm SHA256
```

**Requirements:** Windows 10 or later, with the Microsoft Edge WebView2 runtime. Windows 11 includes it. Most Windows 10 systems include it too.

**The installers are not Authenticode-signed.** Windows SmartScreen may show a warning on the first launch. Choose **More info**, then **Run anyway**, but only if the checksum matches.

**There are no automatic updates.** Vantage has no updater. To get a fix, download the new installer and run it. Your data stays in `%LOCALAPPDATA%\Vantage\`.

**Upgrade from 0.1.0.** Install 0.2.0 over 0.1.0 with the same file type. The MSI upgrades in place, and the NSIS setup finds the earlier install. The database stays in `%LOCALAPPDATA%\Vantage\`. On the first start, 0.2.0 copies the old webview storage from `%LOCALAPPDATA%\com.me.vantage\` and moves todos, XP and preferences into SQLite once. If you installed the MSI, use the 0.2.0 MSI; do not add the setup `.exe` on top of an MSI install, because Windows then lists two copies of Vantage.

## Screenshots

<img src="screenshots/board-default.png" alt="Vantage dashboard with the focus timer, weekly allocation, pipeline counters, platform board, payout totals, notes and not-finished work" width="880">

*Main dashboard: focus timer, weekly allocation, pipeline counters, platform board, earnings ledger, notes and unfinished work.*

<img src="screenshots/week-expanded2.png" alt="Week plan panel with a focus topic, block minutes and percentage for each day of the week" width="880">

*Week plan: set the focus topic and block minutes for each day of the week.*

## Key Features

- **Core desktop & CLI workflows**: 7-day weekly planning, focus timer, work-session logging, system tray menu with focus timer sync, global quick-capture shortcut (`Ctrl+Shift+V` / `Cmd+Shift+V`), platform board & blockers, pipeline counters, USD/INR payout tracking with FX/fee snapshots and an effective hourly rate (`EFF ₹/hr`) badge, and FTS5-searchable notes/timeline.
- **Focus and privacy controls**: Privacy Mode (`Ctrl+Shift+P`) masks every monetary value on screen and never changes stored data or exports. Smart Week-Plan bars compare planned and actual minutes, so a drifted week is visible at a glance.
- **Earnings planning**: client rate cards with agreed-versus-actual variance (`me.py rate`), monthly earnings goals and recurring bills with net surplus and goal streak tracking (`me.py goal` / `bills`), and a printable payout receipt generator (HTML to PDF, `VTG-<id>-<YYYYMMDD>`).
- **Manual update check**: an opt-in button in the About section reads the latest GitHub Release. There are no automatic checks and no telemetry.
- **Data reliability**: WAL-safe SQLite backups with retention pruning (keeps the 10 newest and protects `pre-*` safety backups), optional password-encrypted backups (`.db.enc`), integrity validation (`PRAGMA integrity_check`), safe restoration with pre-restore safety backups, structured JSON export, RFC-4180 CSV exports, and Indian Financial Year (April to March) CSV export.
- **Custom AI prompts**: optional `evening_digest_prompt` and `weekly_debrief_prompt` in `config.json`, editable in the Data Vault modal with reset to default.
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

# ESLint (source, tests and build config)
npm run lint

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
python me.py backup --encrypt
python me.py restore backups/vantage-backup-<ts>.db.enc --decrypt
python me.py export --format json
python me.py export --format csv --fy FY2026-27
python me.py prefs --currency INR --timezone Asia/Kolkata
python me.py todos list
python me.py log 45 "Built the export filter" --platform freelance
python me.py note "Check the payout FX rate"
```

Encrypted backups use a password from an interactive prompt (`getpass`) or the `VANTAGE_BACKUP_PASSWORD` environment variable. The password is never stored in `config.json`, logs, or command-line arguments.

## Optional Local AI Setup

AI features (Evening Digest and Sunday Weekly Debrief) are completely optional. To enable them:
1. Copy `config.example.json` to `%LOCALAPPDATA%\Vantage\config.json` (or edit the auto-created `config.json`).
2. Set `llama_server_bin` to your local `llama-server.exe` path and `model_path` to a local `.gguf` model.
3. Vantage finds the GPU with the most video memory. It reads the real size from the display driver, because the Windows summary value stops at about 4 GB and hides a bigger card. If the card has 2 GB or more, and the model file fits in it, Vantage starts `llama-server` with `--n-gpu-layers 99`. A smaller card, or no card, keeps the model on the CPU. To choose the layers yourself, add `--n-gpu-layers N` to `llama_extra_args`; your value is used as it is.
4. Optional: set `evening_digest_prompt` and/or `weekly_debrief_prompt` in `config.json` to replace the built-in prompts. You can also edit and reset them in the Data Vault modal. Leave a value empty or omit it to use the built-in default.
5. By default, Vantage only contacts `http://127.0.0.1:8080`. When no server or model is configured, all non-AI features continue working normally.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database & Migrations](docs/DATABASE.md)
- [Privacy & Data Ownership](docs/PRIVACY.md)
- [Dependency License Audit](docs/LICENSE_AUDIT.md)
- [Contributing](CONTRIBUTING.md)
- [Releasing](RELEASING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security Policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## Troubleshooting

If the app closes by itself, look in `%LOCALAPPDATA%\Vantage\logs\` for a crash report. Attach the newest file to an issue after you remove any personal text. Vantage sends no telemetry, so this file is the only crash evidence.

## License

Vantage is released under the [MIT License](LICENSE). The dependency check is in the [Dependency License Audit](docs/LICENSE_AUDIT.md).
