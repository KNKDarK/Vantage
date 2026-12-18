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
4. **User-configured AI endpoints**: Vantage only allows loopback AI URLs (`127.0.0.1`, `::1`, or `localhost`) by default. To use a remote endpoint, the user must explicitly set `"allow_remote_ai": true` in `config.json`; Vantage warns that the daily/weekly prompt is sent to that URL when an AI review is requested. HTTP redirects are blocked and responses are capped at 1 MiB.

## Data Ownership & Portability

- You own 100% of your data in `vantage.db`.
- You can export your entire ledger at any time via **Vault & Prefs -> Export JSON / Export CSV** or `python me.py export --format json|csv`.
- CSV exports put an apostrophe before any text cell whose first non-whitespace character is `=`, `+`, `-`, or `@`, or whose first character is tab, carriage return, or newline. Plain signed numbers keep their sign. This stops spreadsheet programs from running untrusted text as a formula.
- JSON exports use one shared contract (`schemaVersion: 2`, UTC ISO-8601 `exportedAt`, camelCase fields) and include all user-data tables. Money fields are exact integer minor units (`amountUsdCents` in USD cents, `settledInrPaise` in INR paise, and `*Minor` for workspace targets). CSV exports cover the same tables with identical headers and RFC-4180 CRLF line endings.
- The workspace budget currency may be USD, INR, or EUR (display-only). Ledger and preference currency stays USD or INR, matching the database constraint. There is no implicit FX conversion: USD and INR stay separate in storage, aggregation, and exports; EUR never converts ledger money.
- You can create portable SQLite backups via **Vault & Prefs -> Create Backup** or `python me.py backup`.
- The optional local PIN is a UI lock only. It does **not** encrypt or password-protect `vantage.db`.
