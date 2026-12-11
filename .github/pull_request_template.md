## What this changes

<!-- One or two sentences. Say why, not only what. -->

## Checks

- [ ] `npm run build`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`
- [ ] `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml`
- [ ] `python -m unittest discover -s tests -v`

## Notes

- [ ] I added or changed a database migration (then read `docs/DATABASE.md`).
- [ ] I changed the CSP or a Tauri config value (then run `npm run tauri dev`).
- [ ] I added a dependency (then update `docs/LICENSE_AUDIT.md`).

<!-- Do not attach a real vantage.db, backup or export. They contain personal data. -->
