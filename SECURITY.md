# Security Policy

## Local-First Security Model

Vantage runs locally on the user's machine and stores all user data in a local SQLite database (`%LOCALAPPDATA%\Vantage\vantage.db` on Windows).

- **No remote telemetry or cloud backend**: Vantage does not include analytics, crash-reporting endpoints, or remote sync servers.
- **Optional local AI**: When AI review or weekly debrief is explicitly triggered, Vantage communicates only with the configured `llama_url` / `llama_health_url` (defaulting to `http://127.0.0.1:8080`).
- **Database safety**: Restoration validates SQLite integrity (`PRAGMA integrity_check`) and Vantage table structure before touching the live database, and creates a pre-restore safety backup first.
- **Local PIN is a UI lock**: The optional local PIN gates the app interface. It is not disk encryption and does **not** encrypt `vantage.db`. Anyone with file access can read the database with SQLite tools.
- **Local AI only**: AI URLs must use `http` or `https`, must not include credentials, and must point to a loopback host (`127.0.0.1`, `::1`, or `localhost`) unless `allow_remote_ai` is explicitly set to `true` in `config.json`. Redirects are blocked and responses are size-limited.

## Reporting a Vulnerability

If you discover a security issue (for example, unsafe file-path handling, SQL injection, or unintended network exposure):

1. **Do not** open a public issue with exploit details.
2. Contact the repository maintainer privately via GitHub Security Advisories (once the public repository is hosted) or direct maintainer contact.
3. Include steps to reproduce, affected files, and potential impact.

## Supported Versions

Security fixes are applied to the `main` branch and included in the next tagged release.
