# Privacy & Data Ownership

## What Data Vantage Stores

All user data is stored locally on the user's machine inside `%LOCALAPPDATA%\Vantage\`:

- **SQLite database (`vantage.db`)**:
  - Work platforms, statuses, next actions, and blockers
  - Work sessions (duration, timestamps, focus mode, notes)
  - Payout records (USD and settled INR)
  - Daily pipeline counts and targets
  - Weekly schedule blocks
  - Notes and FTS5 search index
  - Todos, XP, visit streak dates, weekly debrief text/scores, currency, timezone, and sound preference
- **Configuration (`config.json`)**:
  - Optional local AI URLs/paths (`llama_url`, `llama_health_url`, `llama_server_bin`, `model_path`, `llama_extra_args`) and `git_repos` list.

## Network Activity (Verified Against Source)

Static inspection of `src/`, `src-tauri/src/`, and `me.py` confirms:

1. **No telemetry, analytics, or cloud sync**: The frontend (`src/`) makes zero `fetch` or `XMLHttpRequest` calls. Neither the Rust backend nor `me.py` phones home or contacts any external service automatically.
2. **No web-font requests**: the interface fonts (Inter, JetBrains Mono, Chakra Petch) are stored in the app at `public/fonts`, so opening Vantage never contacts Google Fonts or any other font host.
3. **Optional local AI only**: Outbound HTTP requests occur **only** when the user explicitly triggers an Evening Review or Weekly Debrief, and **only** to the configured `llama_health_url` and `llama_url` (which default to `http://127.0.0.1:8080/health` and `http://127.0.0.1:8080/v1/chat/completions`).
4. **User-configured AI endpoints**: If a user manually edits `config.json` to point `llama_url` to a non-localhost endpoint, Vantage will send the daily/weekly summary prompt to that configured URL when an AI review is requested. With default settings, all AI traffic stays on `127.0.0.1`.

## Data Ownership & Portability

- You own 100% of your data in `vantage.db`.
- You can export your entire ledger at any time via **Vault & Prefs -> Export JSON / Export CSV** or `python me.py export --format json|csv`.
- CSV exports put an apostrophe before any text cell that starts with `=`, `+`, `-`, `@`, tab, or carriage return. This stops spreadsheet programs from running that text as a formula.
- You can create portable SQLite backups via **Vault & Prefs -> Create Backup** or `python me.py backup`.
