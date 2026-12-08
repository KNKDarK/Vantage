# Contributing to Vantage

Thank you for your interest in contributing to Vantage.

## Core Principles

- **Local-first & offline-capable**: Core features must work without cloud services, Python, or a local AI model.
- **No silent data loss**: Schema changes must go through `migrations/` as ordered, idempotent SQL files, and user data must never be overwritten or reset.
- **Shared Rust + Python schema**: `migrations/*.sql` is the single source of truth. Both `src-tauri/src/db.rs` (compile-time embedded) and `me.py` (disk-loaded) apply the exact same migrations.

## Development Setup

### Prerequisites

- Node.js 22+ and npm
- Rust toolchain (`cargo`, `rustc`)
- Tauri v2 Windows prerequisites (MSVC build tools, WebView2)
- Python 3.10+ (only needed for `me.py` CLI and Python tests)

### Running Locally

```powershell
npm install
npm run tauri dev
```

### Verification Commands

Run all four checks before opening a pull request:

```powershell
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
python -m unittest discover -s tests -v
```

## Database Migrations

1. Add a numbered SQL file in `migrations/`, e.g. `0005_your_change.sql`.
2. Register it in `MIGRATIONS` inside `src-tauri/src/db.rs` (`include_str!`).
3. Verify `db::tests::embedded_migrations_match_the_shared_directory` and `test_me.py` pass.

## Pull Request Guidelines

- Keep changes focused and small.
- Never commit personal databases (`*.db`), `config.json`, or local model paths.
- Include tests for new backend, CLI, or frontend logic.
