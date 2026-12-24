# Releasing Vantage

Follow these steps in order. They keep the tag, the version fields and the
published installers in agreement.

## 1. Choose the version

Use [Semantic Versioning](https://semver.org/):

- **Patch** (for example `0.5.1`): bug fixes only.
- **Minor** (`0.3.0`): new features, no breaking data changes.
- **Major** (`1.0.0`): a data migration that cannot roll back, or a change
  that breaks the database or CLI contract.

## 2. Set the version in three places

All three must match. `tests/config.test.mjs` fails the build when they differ.

1. `package.json` → `version`
2. `src-tauri/tauri.conf.json` → `version`
3. `src-tauri/Cargo.toml` → `[package] version`

`src-tauri/Cargo.lock` updates itself on the next build.

## 3. Update the changelog

Move the finished items from `[Unreleased]` into a new version section in
`CHANGELOG.md`, with the date in `YYYY-MM-DD` form.

## 4. Run every check on a clean tree

```bash
npm ci
npm run build
npm run lint
npm test
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
python -m unittest discover -s tests -v
```

The same checks run in `.github/workflows/ci.yml`.

## 5. Build and try the installers

```bash
npm run tauri build -- --bundles msi,nsis
```

Install the MSI on a clean Windows machine or a fresh VM. Check the start
screens, the dashboard, a SQLite write, an export and a backup. Then remove it
and install the NSIS setup once.

## 6. Commit and tag

```bash
git add -A
git commit -m "chore(release): v0.5.0"
git tag -a v0.5.0 -m "Vantage v0.5.0"
git push origin main
git push origin v0.5.0
```

The tag push starts `.github/workflows/release.yml`. It repeats the checks,
builds both installers, writes `SHA256SUMS.txt` and publishes a GitHub
Release.

## 7. Check the published release

- Both files are attached: `.msi` and `-setup.exe`.
- `SHA256SUMS.txt` lists both files, and the workflow verifies both hashes.
- The release notes match the signing state of the installers.
- Download each file and compare its SHA-256 with the checksum file.
- If the release is signed, run `Get-AuthenticodeSignature` on both installers and
  confirm the status is `Valid` before you share the release.

## Upgrade, downgrade and signing policy

- **In-place upgrades:** The MSI keeps the fixed `upgradeCode`
  `494dbddf-df30-5227-b84c-40f339ea08d2`; the NSIS setup uses
  `installMode: currentUser`. Install a newer version over an older one of the
  same installer type. Do not install the NSIS setup over an MSI install.
- **No silent downgrade:** `allowDowngrades: false` is set for Windows installers.
  The MSI refuses an older version over a newer one; NSIS blocks downgrade in
  silent/passive mode and requires uninstalling first in interactive mode. To go down a version, uninstall
  first, then install the older package, and keep a backup of `vantage.db`.
- **Checksums:** Every release publishes `SHA256SUMS.txt` with entries for both
  the MSI and NSIS files. The workflow checks that both artifacts exist and
  recomputes both hashes before publishing.
- **Optional Authenticode signing:** Signing runs only when the repository
  secrets `WINDOWS_CERTIFICATE_BASE64` (base64 PFX) and
  `WINDOWS_CERTIFICATE_PASSWORD` are set. The workflow signs both installers and
  verifies each signature with `Get-AuthenticodeSignature`. Without those
  secrets, unsigned installers still build and pass the checks; the release
  notes then warn about SmartScreen.

## One-time maintainer setup (GitHub)

Do this once, before the repo goes public:

1. **Settings → Branches → Add branch protection rule** for `main`.
   Require a pull request, require the `Verify` and `Dependency audit` checks,
   and block force pushes.
2. **Settings → Code security → Private vulnerability reporting**: on. The
   security policy sends reports there.
3. **Settings → General → Features → Discussions**: on, if you want a place
   for questions.
4. Add the topics `tauri`, `react`, `sqlite`, `productivity` and
   `local-first` on the repository page.

These settings live on GitHub, not in the repo. A clone cannot set them.

## Notes

- **Signing.** Unsigned installers show a SmartScreen warning. To sign, add
  the two optional GitHub secrets described above. Do not claim a release is
  signed unless `Get-AuthenticodeSignature` returns `Valid` for both files.
- **No automatic updates.** Vantage has no updater. Users get a fix only when
  they download and run the new installer.
- **Do not move an existing tag.** Add a new patch version instead.
