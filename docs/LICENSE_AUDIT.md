# Dependency License Audit & Open-Source Licensing Evaluation

> [!IMPORTANT]
> This audit summarizes license metadata declared in `package-lock.json` and `src-tauri/Cargo.lock` (`cargo metadata`). It is an engineering inventory, **not legal advice**, and does not assert legal clearance for every transitive third-party component.

## Project License Status

**Vantage uses the MIT License** (see [`LICENSE`](../LICENSE)). The owner chose MIT because it is short, widely understood, and compatible with every dependency below. Change this file if you want a different license before you publish a release.

### Evaluation of Candidate Licenses

1. **MIT License (Recommended for simplicity)**
   - **Pros**: Short, permissive, widely understood in the TypeScript/React/Rust/Tauri ecosystem, compatible with all permissive dependencies.
   - **Cons**: No explicit patent grant clause (unlike Apache 2.0).
2. **Apache License 2.0**
   - **Pros**: Permissive with an explicit patent grant and contributor patent retaliation clause; standard in many Rust/Tauri projects.
   - **Cons**: Requires preserving `NOTICE` files if redistributing binaries/source with Apache-2.0 notices.
3. **Dual License (`MIT OR Apache-2.0`)**
   - **Pros**: Idiomatic for Rust projects; downstream users can choose either MIT or Apache 2.0.

## Frontend / Node Dependencies (`package-lock.json`)

Direct dependencies (`package.json`):
- `@tauri-apps/api`, `@tauri-apps/cli`, `react`, `react-dom`, `react-markdown`, `remark-gfm`, `tailwindcss`, `typescript`, `vite`

Transitive license counts from `package-lock.json`:
- `MIT`: 233
- `Apache-2.0 OR MIT`: 13
- `MPL-2.0`: 12
- `ISC`: 6
- `Apache-2.0`: 3
- `0BSD`: 1
- `CC-BY-4.0`: 1
- `BlueOak-1.0.0`: 1
- `BSD-3-Clause`: 1
- Unspecified: 0

## Rust / Tauri Dependencies (`src-tauri/Cargo.lock`)

Direct dependencies (`src-tauri/Cargo.toml`):
- `tauri`, `tauri-build`, `tauri-plugin-single-instance`, `serde`, `serde_json`, `rusqlite` (`bundled`), `reqwest`, `jiff`

`jiff` 0.2.46 and its timezone database crates declare `Unlicense OR MIT`; they are included in the transitive license counts above. The default Windows feature set bundles IANA timezone data and uses Windows timezone APIs, so named-zone lookup does not require system zoneinfo files.

Transitive license counts from `cargo metadata --format-version 1`:
- `MIT OR Apache-2.0` / `Apache-2.0 OR MIT` / `MIT/Apache-2.0` / `Apache-2.0/MIT` / `Apache-2.0 / MIT`: 287
- `MIT`: 112
- `Unicode-3.0`: 18
- `Zlib OR Apache-2.0 OR MIT` / `MIT OR Zlib OR Apache-2.0` / `MIT OR Apache-2.0 OR Zlib`: 21
- `Unlicense OR MIT` / `Unlicense/MIT`: 16
- `MPL-2.0`: 5
- `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT`: 5
- `BSD-3-Clause`: 3
- `ISC`: 3
- `Apache-2.0`: 3
- `Zlib`: 2
- `MIT OR Apache-2.0 OR LGPL-2.1-or-later`: 2 (dual/multi-licensed; MIT or Apache-2.0 selectable)
- Other permissive combinations (`BSD-2-Clause`, `0BSD`, `CC0-1.0`, `BSL-1.0`, `Apache-2.0 WITH LLVM-exception`): 12

## Redistribution Notes & Unresolved Questions

1. **No GPL-only or AGPL-only crates/packages** were detected in `package-lock.json` or `Cargo.lock`.
2. **`MPL-2.0` components** (12 npm dev/build or runtime packages, 5 Rust crates): `MPL-2.0` is a weak file-level copyleft license. Unmodified use in an MIT/Apache-2.0 application is generally compatible, but if you modify any `MPL-2.0` source file, those file-level changes must remain under `MPL-2.0`.
3. **`CC-BY-4.0` (1 npm package)** and **`Apache-2.0` / `BSD-3-Clause` notices**: Distributing compiled Windows installers (`.msi` / `.exe`) may require generating a third-party license/attribution notice bundle (e.g. `cargo-about` / license notice file) if distributing binaries publicly.
4. **Bundled SQLite (`rusqlite` `bundled` feature)**: SQLite C source is dedicated to the public domain.
5. **WebView2**: On Windows, Tauri v2 uses Microsoft Edge WebView2 Runtime (system component / bootstrapper).
6. **Optional `llama-server` & local models**: Not bundled with Vantage; users provide their own binary and model weights under their respective licenses.
7. **Open question**: decide whether to include a generated `THIRD_PARTY_NOTICES.txt` in binary releases.
