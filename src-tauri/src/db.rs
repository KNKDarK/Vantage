//! Database location, schema migrations and one-time import of the legacy
//! `%LOCALAPPDATA%\me\me.db` database.
//!
//! The SQL migrations in `migrations/` are the single source of truth shared
//! with `me.py`; they are embedded here at compile time so the packaged app
//! never depends on files next to the executable.

use hmac::{Hmac, Mac};
use pbkdf2::pbkdf2_hmac;
use rusqlite::backup::Backup;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use sha2::Sha256;
use std::collections::HashSet;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

// ---------------------------------------------------------------------------
// Optional password-encrypted backups (.db.enc)
//
// Format (shared byte-for-byte with `me.py`; stdlib-only on the Python side):
//   magic "VANTAGE-ENC-V1\n\0" (16 bytes) || iterations u32 BE || salt 16 bytes
//   || nonce 16 bytes || ciphertext || HMAC-SHA256 tag 32 bytes
// Keys: PBKDF2-HMAC-SHA256(password, salt, iterations, 64) -> 32-byte enc_key +
// 32-byte mac_key. Keystream: HMAC-SHA256(enc_key, nonce || counter_be_u64)
// starting at counter 1, XORed with plaintext. Tag covers header + ciphertext.
// ---------------------------------------------------------------------------

const ENC_MAGIC: &[u8; 16] = b"VANTAGE-ENC-V1\n\0";
const ENC_PBKDF2_ITERATIONS: u32 = 210_000;
const ENC_MAX_ITERATIONS: u32 = 10_000_000;
const ENC_SALT_LEN: usize = 16;
const ENC_NONCE_LEN: usize = 16;
const ENC_TAG_LEN: usize = 32;
const ENC_HEADER_LEN: usize = 16 + 4 + ENC_SALT_LEN + ENC_NONCE_LEN;

fn derive_backup_keys(password: &str, salt: &[u8], iterations: u32) -> ([u8; 32], [u8; 32]) {
    let mut master = [0u8; 64];
    pbkdf2_hmac::<Sha256>(password.as_bytes(), salt, iterations, &mut master);
    let mut enc_key = [0u8; 32];
    let mut mac_key = [0u8; 32];
    enc_key.copy_from_slice(&master[..32]);
    mac_key.copy_from_slice(&master[32..]);
    master.fill(0);
    (enc_key, mac_key)
}

fn xor_backup_keystream(enc_key: &[u8; 32], nonce: &[u8], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    for (counter, chunk) in (1_u64..).zip(data.chunks(32)) {
        let mut mac = Hmac::<Sha256>::new_from_slice(enc_key).expect("HMAC accepts any key size");
        mac.update(nonce);
        mac.update(&counter.to_be_bytes());
        let block = mac.finalize().into_bytes();
        out.extend(chunk.iter().zip(block.iter()).map(|(byte, key)| byte ^ key));
    }
    out
}

fn backup_tag(mac_key: &[u8; 32], body: &[u8]) -> [u8; ENC_TAG_LEN] {
    let mut mac = Hmac::<Sha256>::new_from_slice(mac_key).expect("HMAC accepts any key size");
    mac.update(body);
    let tag = mac.finalize().into_bytes();
    let mut out = [0u8; ENC_TAG_LEN];
    out.copy_from_slice(&tag);
    out
}

/// Encrypts arbitrary bytes into the Vantage `.db.enc` format.
pub fn encrypt_backup_bytes(password: &str, plaintext: &[u8]) -> Result<Vec<u8>, String> {
    if password.is_empty() {
        return Err("Backup password cannot be empty.".into());
    }
    let mut salt = [0u8; ENC_SALT_LEN];
    let mut nonce = [0u8; ENC_NONCE_LEN];
    getrandom::getrandom(&mut salt).map_err(|e| format!("Could not generate backup salt: {e}"))?;
    getrandom::getrandom(&mut nonce)
        .map_err(|e| format!("Could not generate backup nonce: {e}"))?;
    let (enc_key, mac_key) = derive_backup_keys(password, &salt, ENC_PBKDF2_ITERATIONS);
    let mut out = Vec::with_capacity(ENC_HEADER_LEN + plaintext.len() + ENC_TAG_LEN);
    out.extend_from_slice(ENC_MAGIC);
    out.extend_from_slice(&ENC_PBKDF2_ITERATIONS.to_be_bytes());
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&xor_backup_keystream(&enc_key, &nonce, plaintext));
    let tag = backup_tag(&mac_key, &out);
    out.extend_from_slice(&tag);
    Ok(out)
}

/// Decrypts and authenticates a Vantage `.db.enc` payload.
pub fn decrypt_backup_bytes(password: &str, payload: &[u8]) -> Result<Vec<u8>, String> {
    if password.is_empty() {
        return Err("Backup password cannot be empty.".into());
    }
    const INVALID: &str = "Incorrect password or corrupted encrypted backup.";
    if payload.len() < ENC_HEADER_LEN + ENC_TAG_LEN {
        return Err("Encrypted backup is truncated or not a Vantage encrypted backup.".into());
    }
    if &payload[..ENC_MAGIC.len()] != ENC_MAGIC {
        return Err("Not a Vantage encrypted backup (.db.enc).".into());
    }
    let iterations = u32::from_be_bytes([payload[16], payload[17], payload[18], payload[19]]);
    if iterations == 0 || iterations > ENC_MAX_ITERATIONS {
        return Err(INVALID.into());
    }
    let salt = &payload[20..20 + ENC_SALT_LEN];
    let nonce = &payload[20 + ENC_SALT_LEN..ENC_HEADER_LEN];
    let body = &payload[..payload.len() - ENC_TAG_LEN];
    let tag = &payload[payload.len() - ENC_TAG_LEN..];
    let (enc_key, mac_key) = derive_backup_keys(password, salt, iterations);
    let mut mac = Hmac::<Sha256>::new_from_slice(&mac_key).expect("HMAC accepts any key size");
    mac.update(body);
    if mac.verify_slice(tag).is_err() {
        return Err(INVALID.into());
    }
    Ok(xor_backup_keystream(
        &enc_key,
        nonce,
        &body[ENC_HEADER_LEN..],
    ))
}

pub const APP_DIR_NAME: &str = "Vantage";
pub const DB_FILE: &str = "vantage.db";
pub const CONFIG_FILE: &str = "config.json";
pub const LOCK_FILE: &str = "vantage.lock";
pub const LOCALSTORAGE_MARKER_FILE: &str = "localstorage.migrated";
pub const LOCK_WAIT: Duration = Duration::from_secs(5);
pub const LEGACY_DIR_NAME: &str = "me";
pub const LEGACY_DB_FILE: &str = "me.db";

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_baseline",
        sql: include_str!("../../migrations/0001_baseline.sql"),
    },
    Migration {
        version: 2,
        name: "0002_platform_blocker",
        sql: include_str!("../../migrations/0002_platform_blocker.sql"),
    },
    Migration {
        version: 3,
        name: "0003_platform_rates_and_schedule",
        sql: include_str!("../../migrations/0003_platform_rates_and_schedule.sql"),
    },
    Migration {
        version: 4,
        name: "0004_todos_rewards_and_preferences",
        sql: include_str!("../../migrations/0004_todos_rewards_and_preferences.sql"),
    },
    Migration {
        version: 5,
        name: "0005_onboarding_preferences",
        sql: include_str!("../../migrations/0005_onboarding_preferences.sql"),
    },
    Migration {
        version: 6,
        name: "0006_onboarding_profile_and_goals",
        sql: include_str!("../../migrations/0006_onboarding_profile_and_goals.sql"),
    },
    Migration {
        version: 7,
        name: "0007_operator_gate_and_workspace_matrix",
        sql: include_str!("../../migrations/0007_operator_gate_and_workspace_matrix.sql"),
    },
    Migration {
        version: 8,
        name: "0008_query_indexes",
        sql: include_str!("../../migrations/0008_query_indexes.sql"),
    },
    Migration {
        version: 9,
        name: "0009_money_minor_units",
        sql: include_str!("../../migrations/0009_money_minor_units.sql"),
    },
    Migration {
        version: 10,
        name: "0010_fx_fee_snapshots_effhrate",
        sql: include_str!("../../migrations/0010_fx_fee_snapshots_effhrate.sql"),
    },
    Migration {
        version: 11,
        name: "0011_platform_rate_card",
        sql: include_str!("../../migrations/0011_platform_rate_card.sql"),
    },
    Migration {
        version: 12,
        name: "0012_goals_and_recurring_bills",
        sql: include_str!("../../migrations/0012_goals_and_recurring_bills.sql"),
    },
];

/// Tables that identify a database as the legacy personal Vantage schema.
const LEGACY_CORE_TABLES: [&str; 6] = [
    "platforms",
    "work_sessions",
    "payouts",
    "pipeline_logs",
    "daily_targets",
    "notes",
];

const HISTORY_DDL: &str = "
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
);";

/// Newest known schema version; used by the tests to assert agreement with
/// `me.py` and with the migration files on disk.
#[cfg(test)]
pub fn latest_version() -> i64 {
    MIGRATIONS.last().map(|m| m.version).unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Connection helpers
// ---------------------------------------------------------------------------

/// Opens a connection with the pragmas Vantage relies on so the GUI and the
/// Python CLI can write to the same file concurrently.
pub fn open(db_path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(db_path)?;
    conn.busy_timeout(Duration::from_millis(5000))?;
    let _: String = conn
        .query_row("PRAGMA journal_mode=WAL", [], |row| row.get(0))
        .unwrap_or_default();
    conn.execute_batch(
        "PRAGMA busy_timeout=5000;
         PRAGMA synchronous=NORMAL;
         PRAGMA foreign_keys=ON;
         PRAGMA temp_store=MEMORY;",
    )?;
    Ok(conn)
}

/// Runs a write closure inside an immediate transaction so concurrent Rust/Python
/// writers serialize cleanly without mid-transaction SQLITE_BUSY upgrades.
pub fn with_immediate_tx<T>(
    conn: &Connection,
    f: impl FnOnce(&Connection) -> rusqlite::Result<T>,
) -> Result<T, String> {
    conn.execute_batch("BEGIN IMMEDIATE;")
        .map_err(|e| format!("begin transaction: {e}"))?;
    match f(conn) {
        Ok(val) => {
            conn.execute_batch("COMMIT;")
                .map_err(|e| format!("commit transaction: {e}"))?;
            Ok(val)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(err.to_string())
        }
    }
}

fn user_tables(conn: &Connection) -> rusqlite::Result<HashSet<String>> {
    let mut stmt = conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    rows.collect()
}

fn has_column(conn: &Connection, table: &str, column: &str) -> rusqlite::Result<bool> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    for name in rows {
        if name? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Highest applied migration, or 0 when the database has no history yet.
pub fn schema_version(conn: &Connection) -> rusqlite::Result<i64> {
    let tables = user_tables(conn)?;
    if !tables.contains("schema_migrations") {
        return Ok(0);
    }
    conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )
}

// ---------------------------------------------------------------------------
// Migrations
// ---------------------------------------------------------------------------

/// Applies every pending migration and returns the resulting schema version.
///
/// Databases without a history table are recognised first: an empty file is a
/// fresh install, the legacy personal schema is baselined at the version it
/// already satisfies, and anything else is refused untouched.
fn applied_versions(conn: &Connection) -> Result<HashSet<i64>, String> {
    let mut stmt = conn
        .prepare("SELECT version FROM schema_migrations")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, i64>(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<HashSet<i64>>>()
        .map_err(|e| e.to_string())
}

pub fn migrate(conn: &Connection) -> Result<i64, String> {
    loop {
        conn.execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| format!("begin migration transaction: {e}"))?;
        let step = (|| -> Result<Option<i64>, String> {
            conn.execute_batch(HISTORY_DDL).map_err(|e| e.to_string())?;
            let tables = user_tables(conn).map_err(|e| e.to_string())?;
            let mut applied = applied_versions(conn)?;

            // Re-read the schema and history inside the write lock. A second
            // runtime may have migrated while this one waited for BEGIN IMMEDIATE.
            if applied.is_empty() {
                let has_existing = tables.iter().any(|table| table != "schema_migrations");
                if has_existing {
                    let baseline = legacy_baseline(conn)?;
                    record_baseline_in_tx(conn, baseline)?;
                    applied = (1..=baseline).collect();
                }
            }

            if let Some(migration) = MIGRATIONS
                .iter()
                .find(|migration| !applied.contains(&migration.version))
            {
                apply_migration_in_tx(conn, migration)?;
                return Ok(None);
            }
            // A table rebuild must never leave the database structurally unsound.
            // Both pragmas are safe inside the write transaction held by migrate().
            let integrity: String = conn
                .query_row("PRAGMA integrity_check", [], |row| row.get(0))
                .map_err(|e| format!("integrity_check after migration: {e}"))?;
            if integrity != "ok" {
                return Err(format!("migration left an invalid database: {integrity}"));
            }
            let mut fk_stmt = conn
                .prepare("PRAGMA foreign_key_check")
                .map_err(|e| format!("foreign_key_check prepare: {e}"))?;
            let mut fk_rows = fk_stmt
                .query([])
                .map_err(|e| format!("foreign_key_check: {e}"))?;
            if fk_rows
                .next()
                .map_err(|e| format!("foreign_key_check row: {e}"))?
                .is_some()
            {
                return Err("migration left foreign key violations".into());
            }
            drop(fk_rows);
            drop(fk_stmt);

            let version = schema_version(conn).map_err(|e| e.to_string())?;
            Ok(Some(version))
        })();

        match step {
            Ok(None) => {
                if let Err(error) = conn.execute_batch("COMMIT;") {
                    let _ = conn.execute_batch("ROLLBACK;");
                    return Err(format!("commit migration: {error}"));
                }
            }
            Ok(Some(version)) => {
                if let Err(error) = conn.execute_batch("COMMIT;") {
                    let _ = conn.execute_batch("ROLLBACK;");
                    return Err(format!("commit migration: {error}"));
                }
                return Ok(version);
            }
            Err(error) => {
                let _ = conn.execute_batch("ROLLBACK;");
                return Err(error);
            }
        }
    }
}

/// Which of the embedded migrations the legacy personal schema already satisfies.
fn legacy_baseline(conn: &Connection) -> Result<i64, String> {
    let tables = user_tables(conn).map_err(|e| e.to_string())?;
    let missing: Vec<&str> = LEGACY_CORE_TABLES
        .iter()
        .copied()
        .filter(|table| !tables.contains(*table))
        .collect();
    if !missing.is_empty() {
        return Err(format!(
            "refusing to modify an unrecognised database (missing tables: {}). \
             Move the file aside or start Vantage with an empty data folder instead.",
            missing.join(", ")
        ));
    }
    let has_blocker = has_column(conn, "platforms", "blocker").map_err(|e| e.to_string())?;
    Ok(if has_blocker { 2 } else { 1 })
}

fn record_baseline_in_tx(conn: &Connection, baseline: i64) -> Result<(), String> {
    for migration in MIGRATIONS.iter().filter(|m| m.version <= baseline) {
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
             VALUES (?1, ?2, datetime('now'))",
            params![migration.version, migration.name],
        )
        .map_err(|e| format!("baseline existing database failed: {e}"))?;
    }
    Ok(())
}

fn apply_migration_in_tx(conn: &Connection, migration: &Migration) -> Result<(), String> {
    conn.execute_batch(migration.sql)
        .and_then(|_| {
            conn.execute(
                "INSERT INTO schema_migrations (version, name, applied_at)
                 VALUES (?1, ?2, datetime('now'))",
                params![migration.version, migration.name],
            )
        })
        .map_err(|e| format!("migration {} failed: {e}", migration.name))?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct InitReport {
    pub schema_version: i64,
}

/// Creates the data folder and database when missing, then brings the schema
/// up to date. Safe to call on every launch and never resets existing data.
pub fn initialize(db_path: &Path) -> Result<InitReport, String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!(
                "could not create the Vantage data folder {}: {e}",
                parent.display()
            )
        })?;
    }
    recover_interrupted_restore(db_path)?;
    let conn = open(db_path).map_err(|e| describe_db_error(db_path, "open", &e.to_string()))?;
    let version = migrate(&conn).map_err(|e| describe_db_error(db_path, "initialise", &e))?;
    drop(conn);
    Ok(InitReport {
        schema_version: version,
    })
}

fn describe_db_error(path: &Path, action: &str, error: &str) -> String {
    format!(
        "could not {action} the Vantage database at {}: {error}. \
         Check that the folder is writable and that the file is a valid SQLite database; \
         nothing was deleted.",
        path.display()
    )
}

// ---------------------------------------------------------------------------
// Legacy `%LOCALAPPDATA%\me` import
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LegacyOutcome {
    /// No legacy database to import, or the destination already exists.
    NotNeeded,
    /// The legacy database was copied into the new location.
    Migrated,
    /// This destination was created from that legacy database earlier.
    AlreadyImported,
    /// Both databases exist and neither was touched.
    Conflict,
    /// The import failed; the original database and its backup were preserved.
    Failed,
}

impl LegacyOutcome {
    pub fn as_str(&self) -> &'static str {
        match self {
            LegacyOutcome::NotNeeded => "notNeeded",
            LegacyOutcome::Migrated => "migrated",
            LegacyOutcome::AlreadyImported => "alreadyImported",
            LegacyOutcome::Conflict => "conflict",
            LegacyOutcome::Failed => "failed",
        }
    }
}

#[derive(Debug, Clone)]
pub struct LegacyReport {
    pub outcome: LegacyOutcome,
    pub message: Option<String>,
}

impl LegacyReport {
    fn new(outcome: LegacyOutcome, message: Option<String>) -> Self {
        Self { outcome, message }
    }
}

fn existing_legacy_report(dest: &Path, source: &Path) -> LegacyReport {
    if !source.exists() {
        return LegacyReport::new(LegacyOutcome::NotNeeded, None);
    }
    match legacy_import_source(dest) {
        Some(origin) if same_file(&origin, source) => LegacyReport::new(
            LegacyOutcome::AlreadyImported,
            Some(format!(
                "Existing data from {} is already in use.",
                source.display()
            )),
        ),
        _ => LegacyReport::new(
            LegacyOutcome::Conflict,
            Some(format!(
                "Both {} and {} exist. Vantage is using {} and left both databases untouched; \
                 remove or rename one of them if you want a single source of truth.",
                source.display(),
                dest.display(),
                dest.display()
            )),
        ),
    }
}

fn unique_legacy_temp_path(new_dir: &Path) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0);
    loop {
        let candidate = new_dir.join(format!(
            ".{DB_FILE}.legacy-{}-{stamp}-{}.tmp",
            std::process::id(),
            TEMP_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        if !candidate.exists() {
            return candidate;
        }
    }
}

fn cleanup_legacy_temp(path: &Path) {
    let _ = fs::remove_file(path);
    let _ = remove_wal_sidecars(path);
}

#[cfg(windows)]
fn move_file_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;
    let from_wide: Vec<u16> = from
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let to_wide: Vec<u16> = to
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let ok = unsafe { MoveFileExW(from_wide.as_ptr(), to_wide.as_ptr(), MOVEFILE_WRITE_THROUGH) };
    if ok == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn move_file_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::hard_link(from, to)?;
    let _ = fs::remove_file(from);
    Ok(())
}

/// Copies `legacy_dir/me.db` to `new_dir/vantage.db` exactly once.
///
/// The whole check-and-import runs under `vantage.lock`. The live destination
/// is never overwritten and only this attempt's unique temporary file is
/// removed on failure. Pass `held` when the caller already owns the lock.
#[cfg(test)]
pub fn migrate_legacy(new_dir: &Path, legacy_dir: &Path) -> LegacyReport {
    migrate_legacy_with_lock(new_dir, legacy_dir, None)
}

pub fn migrate_legacy_with_lock(
    new_dir: &Path,
    legacy_dir: &Path,
    held: Option<&FileLock>,
) -> LegacyReport {
    let owned_lock = if held.is_none() {
        match acquire_lock(new_dir) {
            Ok(lock) => Some(lock),
            Err(error) => {
                let source = legacy_dir.join(LEGACY_DB_FILE);
                return LegacyReport::new(
                    LegacyOutcome::Failed,
                    Some(format!(
                        "Could not lock {} before importing {}: {error}. \
                         The original database was left untouched.",
                        new_dir.display(),
                        source.display()
                    )),
                );
            }
        }
    } else {
        None
    };
    let _guard = held.or(owned_lock.as_ref());

    let dest = new_dir.join(DB_FILE);
    let source = legacy_dir.join(LEGACY_DB_FILE);
    if dest.exists() {
        return existing_legacy_report(&dest, &source);
    }
    if !source.exists() {
        return LegacyReport::new(LegacyOutcome::NotNeeded, None);
    }

    let mut backup: Option<PathBuf> = None;
    let temp_path = unique_legacy_temp_path(new_dir);
    let outcome = (|| -> Result<(), String> {
        if !source.is_file() {
            return Err(format!("{} is not a readable file", source.display()));
        }
        fs::create_dir_all(new_dir).map_err(|e| {
            format!(
                "could not create the Vantage data folder {}: {e}",
                new_dir.display()
            )
        })?;
        backup = Some(copy_to_unique_backup(&source)?);
        import_database(&source, &temp_path)?;
        sync_file(&temp_path)?;

        if dest.exists() {
            return Err("destination appeared during import".into());
        }
        move_file_no_replace(&temp_path, &dest)
            .map_err(|e| format!("could not move imported database into place: {e}"))?;
        Ok(())
    })();

    match outcome {
        Ok(()) => {
            copy_legacy_config(new_dir, legacy_dir);
            LegacyReport::new(
                LegacyOutcome::Migrated,
                Some(format!(
                    "Imported existing Vantage data from {} (backup kept at {}).",
                    source.display(),
                    backup
                        .as_ref()
                        .map(|path| path.display().to_string())
                        .unwrap_or_default()
                )),
            )
        }
        Err(error) => {
            cleanup_legacy_temp(&temp_path);
            if dest.exists() {
                // Another process created the destination. Preserve it and
                // report the explicit existing-destination status.
                return existing_legacy_report(&dest, &source);
            }
            LegacyReport::new(
                LegacyOutcome::Failed,
                Some(format!(
                    "Could not migrate {} to {}: {error}. \
                     The original database was left untouched{}. \
                     Rename or remove it to start with a fresh database.",
                    source.display(),
                    dest.display(),
                    backup
                        .as_ref()
                        .map(|path| format!(" and a backup was written to {}", path.display()))
                        .unwrap_or_default()
                )),
            )
        }
    }
}

/// Copies `legacy_dir/config.json` next to the new database when that file is
/// missing. Existing configuration is never replaced.
pub fn copy_legacy_config(new_dir: &Path, legacy_dir: &Path) {
    let dest = new_dir.join(CONFIG_FILE);
    let source = legacy_dir.join(CONFIG_FILE);
    if dest.exists() || !source.is_file() {
        return;
    }
    if let Ok(bytes) = fs::read(&source) {
        let _ = fs::create_dir_all(new_dir);
        let _ = fs::write(&dest, bytes);
    }
}

fn same_file(a: &str, b: &Path) -> bool {
    Path::new(a) == b
}

fn import_database(source: &Path, dest: &Path) -> Result<(), String> {
    let source_conn =
        Connection::open(source).map_err(|e| format!("cannot open {}: {e}", source.display()))?;
    let integrity: String = source_conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| {
            format!(
                "{} is not a readable SQLite database: {e}",
                source.display()
            )
        })?;
    if integrity != "ok" {
        return Err(format!(
            "{} failed SQLite's integrity check: {integrity}",
            source.display()
        ));
    }

    let tables = user_tables(&source_conn).map_err(|e| e.to_string())?;
    let missing: Vec<&str> = LEGACY_CORE_TABLES
        .iter()
        .copied()
        .filter(|table| !tables.contains(*table))
        .collect();
    if !missing.is_empty() {
        return Err(format!(
            "{} does not look like a Vantage database (missing tables: {})",
            source.display(),
            missing.join(", ")
        ));
    }

    let source_counts = table_counts(&source_conn)?;
    copy_database(&source_conn, dest)?;
    drop(source_conn);

    let dest_conn = open(dest).map_err(|e| format!("cannot open {}: {e}", dest.display()))?;

    // The raw copy must match the source before migrations add default rows.
    let integrity: String = dest_conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| format!("cannot verify {}: {e}", dest.display()))?;
    if integrity != "ok" {
        return Err(format!(
            "the copied database failed SQLite's integrity check: {integrity}"
        ));
    }
    let copied = table_counts(&dest_conn)?;
    if copied != source_counts {
        return Err(format!(
            "row counts differ after the copy (source {source_counts:?}, copy {copied:?})"
        ));
    }

    // Migrations may add default rows but must never drop personal rows.
    migrate(&dest_conn)?;
    let migrated = table_counts(&dest_conn)?;
    for ((table, before), (_, after)) in source_counts.iter().zip(migrated.iter()) {
        if after < before {
            return Err(format!(
                "migration removed {table} rows ({before} before, {after} after)"
            ));
        }
    }

    dest_conn
        .execute(
            "INSERT OR REPLACE INTO app_meta (key, value) VALUES
                ('legacy_import_source', ?1),
                ('legacy_import_at', datetime('now'))",
            params![source.display().to_string()],
        )
        .map_err(|e| format!("could not record the import: {e}"))?;
    checkpoint_truncate(&dest_conn, "imported database")?;
    let _: String = dest_conn
        .query_row("PRAGMA journal_mode=DELETE", [], |row| row.get(0))
        .map_err(|e| format!("finalize imported database journal: {e}"))?;
    drop(dest_conn);
    remove_wal_sidecars(dest)?;
    Ok(())
}

fn table_counts(conn: &Connection) -> Result<Vec<(String, i64)>, String> {
    let mut counts = Vec::new();
    for table in LEGACY_CORE_TABLES {
        let count: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .map_err(|e| format!("count {table}: {e}"))?;
        counts.push((table.to_string(), count));
    }
    Ok(counts)
}

/// Uses SQLite's online backup API, which reads through the WAL so a database
/// with live `-wal`/`-shm` files is copied consistently.
fn copy_database(from: &Connection, to_path: &Path) -> Result<(), String> {
    let mut to = Connection::open(to_path)
        .map_err(|e| format!("cannot create {}: {e}", to_path.display()))?;
    let backup = Backup::new(from, &mut to)
        .map_err(|e| format!("cannot start the copy to {}: {e}", to_path.display()))?;
    backup
        .run_to_completion(256, Duration::from_millis(0), None)
        .map_err(|e| format!("copy to {} failed: {e}", to_path.display()))?;
    Ok(())
}

fn copy_to_unique_backup(source: &Path) -> Result<PathBuf, String> {
    let backup = unique_backup_path(source);
    let conn =
        Connection::open(source).map_err(|e| format!("cannot open {}: {e}", source.display()))?;
    copy_database(&conn, &backup)?;
    Ok(backup)
}

fn unique_backup_path(source: &Path) -> PathBuf {
    let dir = source.parent().unwrap_or_else(|| Path::new("."));
    let stem = source
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(LEGACY_DB_FILE);
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    let mut candidate = dir.join(format!("{stem}.backup-{stamp}"));
    let mut suffix = 1;
    while candidate.exists() {
        candidate = dir.join(format!("{stem}.backup-{stamp}-{suffix}"));
        suffix += 1;
    }
    candidate
}

fn legacy_import_source(db_path: &Path) -> Option<String> {
    let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let tables = user_tables(&conn).ok()?;
    if !tables.contains("app_meta") {
        return None;
    }
    conn.query_row(
        "SELECT value FROM app_meta WHERE key = 'legacy_import_source'",
        [],
        |row| row.get(0),
    )
    .optional()
    .ok()
    .flatten()
}

// ---------------------------------------------------------------------------
// Atomic replace, cross-process lock, and path confinement
// ---------------------------------------------------------------------------

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[cfg(windows)]
#[repr(C)]
struct LockOverlapped {
    internal: usize,
    internal_high: usize,
    offset: u32,
    offset_high: u32,
    h_event: *mut std::ffi::c_void,
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn MoveFileExW(existing_file_name: *const u16, new_file_name: *const u16, flags: u32) -> i32;
    fn LockFileEx(
        file: *mut std::ffi::c_void,
        flags: u32,
        reserved: u32,
        bytes_low: u32,
        bytes_high: u32,
        overlapped: *mut LockOverlapped,
    ) -> i32;
    fn UnlockFileEx(
        file: *mut std::ffi::c_void,
        reserved: u32,
        bytes_low: u32,
        bytes_high: u32,
        overlapped: *mut LockOverlapped,
    ) -> i32;
}

/// Replaces `to` with `from`. On Windows this uses MoveFileExW with
/// REPLACE_EXISTING | WRITE_THROUGH, so a failed replace never deletes the old
/// file first. Other platforms rely on atomic rename.
#[cfg(windows)]
pub fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;
    let from_wide: Vec<u16> = from
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let to_wide: Vec<u16> = to
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let ok = unsafe {
        MoveFileExW(
            from_wide.as_ptr(),
            to_wide.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
pub fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::rename(from, to)
}

/// Process-wide exclusive lock on byte 0 of `<data_dir>/vantage.lock`.
/// Both Rust and Python use exclusive byte-range locks on this byte, so an
/// active CLI session blocks restore/reset and vice versa.
pub struct FileLock {
    file: File,
}

impl Drop for FileLock {
    fn drop(&mut self) {
        let _ = unlock_file(&self.file);
    }
}

#[cfg(windows)]
fn try_lock_file(file: &File) -> std::io::Result<bool> {
    use std::os::windows::io::AsRawHandle;
    const LOCKFILE_FAIL_IMMEDIATELY: u32 = 0x1;
    const LOCKFILE_EXCLUSIVE_LOCK: u32 = 0x2;
    const ERROR_LOCK_VIOLATION: i32 = 33;
    let mut overlapped: LockOverlapped = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        LockFileEx(
            file.as_raw_handle(),
            LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
            0,
            1,
            0,
            &mut overlapped,
        )
    };
    if ok != 0 {
        return Ok(true);
    }
    let error = std::io::Error::last_os_error();
    if error.raw_os_error() == Some(ERROR_LOCK_VIOLATION) {
        Ok(false)
    } else {
        Err(error)
    }
}

#[cfg(windows)]
fn unlock_file(file: &File) -> std::io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    let mut overlapped: LockOverlapped = unsafe { std::mem::zeroed() };
    let ok = unsafe { UnlockFileEx(file.as_raw_handle(), 0, 1, 0, &mut overlapped) };
    if ok == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(unix)]
extern "C" {
    fn flock(fd: i32, operation: i32) -> i32;
}

#[cfg(unix)]
fn try_lock_file(file: &File) -> std::io::Result<bool> {
    use std::os::unix::io::AsRawFd;
    const LOCK_EX: i32 = 2;
    const LOCK_NB: i32 = 4;
    let result = unsafe { flock(file.as_raw_fd(), LOCK_EX | LOCK_NB) };
    if result == 0 {
        return Ok(true);
    }
    let error = std::io::Error::last_os_error();
    if error.kind() == std::io::ErrorKind::WouldBlock
        || error.raw_os_error() == Some(11)
        || error.raw_os_error() == Some(35)
    {
        Ok(false)
    } else {
        Err(error)
    }
}

#[cfg(unix)]
fn unlock_file(file: &File) -> std::io::Result<()> {
    use std::os::unix::io::AsRawFd;
    const LOCK_UN: i32 = 8;
    let result = unsafe { flock(file.as_raw_fd(), LOCK_UN) };
    if result == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

fn open_lock_file(path: &Path) -> Result<File, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|e| format!("open lock file {}: {e}", path.display()))?;
    if file
        .metadata()
        .map_err(|e| format!("read lock file {}: {e}", path.display()))?
        .len()
        == 0
    {
        file.seek(SeekFrom::Start(0))
            .map_err(|e| format!("seek lock file {}: {e}", path.display()))?;
        file.write_all(b"0")
            .map_err(|e| format!("write lock file {}: {e}", path.display()))?;
        file.sync_all()
            .map_err(|e| format!("sync lock file {}: {e}", path.display()))?;
    }
    file.seek(SeekFrom::Start(0))
        .map_err(|e| format!("seek lock file {}: {e}", path.display()))?;
    Ok(file)
}

pub fn acquire_lock_at(lock_path: &Path) -> Result<FileLock, String> {
    let file = open_lock_file(lock_path)?;
    let deadline = Instant::now() + LOCK_WAIT;
    loop {
        match try_lock_file(&file) {
            Ok(true) => return Ok(FileLock { file }),
            Ok(false) => {
                if Instant::now() >= deadline {
                    return Err(format!(
                        "Vantage data folder is busy ({} is locked by another process). Close the CLI or other Vantage window and retry.",
                        lock_path.display()
                    ));
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(error) => {
                return Err(format!("could not lock {}: {error}", lock_path.display()));
            }
        }
    }
}

pub fn acquire_lock(data_dir: &Path) -> Result<FileLock, String> {
    acquire_lock_at(&data_dir.join(LOCK_FILE))
}

pub(crate) fn is_symlink_or_reparse(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    false
}

fn reject_protected_name(path: &Path) -> Result<(), String> {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return Err(format!("Invalid destination file name: {}", path.display()));
    };
    let lower = name.to_ascii_lowercase();
    if lower == DB_FILE
        || lower == CONFIG_FILE
        || lower.ends_with("-wal")
        || lower.ends_with("-shm")
        || lower.ends_with("-journal")
    {
        return Err(format!(
            "Refusing to write to protected Vantage file: {}",
            path.display()
        ));
    }
    Ok(())
}

fn resolve_target_parent(candidate: &Path) -> Result<(PathBuf, OsString), String> {
    let absolute = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|e| format!("resolve current folder: {e}"))?
            .join(candidate)
    };
    let file_name = absolute
        .file_name()
        .ok_or_else(|| format!("Invalid destination path: {}", candidate.display()))?
        .to_os_string();
    let parent = absolute
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    if parent.exists() {
        let resolved =
            fs::canonicalize(parent).map_err(|e| format!("resolve {}: {e}", parent.display()))?;
        return Ok((resolved, file_name));
    }

    let mut existing = parent.to_path_buf();
    let mut tail: Vec<OsString> = Vec::new();
    while !existing.exists() {
        let Some(name) = existing.file_name() else {
            return Err(format!("Invalid destination path: {}", candidate.display()));
        };
        tail.push(name.to_os_string());
        let Some(next) = existing.parent() else {
            return Err(format!("Invalid destination path: {}", candidate.display()));
        };
        existing = if next.as_os_str().is_empty() {
            PathBuf::from(".")
        } else {
            next.to_path_buf()
        };
    }
    let mut resolved =
        fs::canonicalize(&existing).map_err(|e| format!("resolve {}: {e}", existing.display()))?;
    for part in tail.iter().rev() {
        let text = part.to_string_lossy();
        if text == "." || text == ".." {
            return Err(format!("Invalid destination path: {}", candidate.display()));
        }
        resolved.push(part);
    }
    Ok((resolved, file_name))
}

fn ensure_allowed_dir(data_dir: &Path, folder: &str) -> Result<PathBuf, String> {
    let dir = data_dir.join(folder);
    fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    let meta = fs::symlink_metadata(&dir).map_err(|e| format!("inspect {}: {e}", dir.display()))?;
    if is_symlink_or_reparse(&meta) || !meta.is_dir() {
        return Err(format!("{} must be a regular directory.", dir.display()));
    }
    fs::canonicalize(&dir).map_err(|e| format!("resolve {}: {e}", dir.display()))
}

fn ensure_confined_parent(root: &Path, parent: &Path) -> Result<PathBuf, String> {
    if !parent.starts_with(root) {
        return Err(format!(
            "Destination is outside the allowed folder {}.",
            root.display()
        ));
    }
    fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    let resolved =
        fs::canonicalize(parent).map_err(|e| format!("resolve {}: {e}", parent.display()))?;
    if !resolved.starts_with(root) {
        return Err(format!(
            "Destination is outside the allowed folder {}.",
            root.display()
        ));
    }
    Ok(resolved)
}

/// Resolves a caller-supplied file path under `<data_dir>/<folder>` and rejects
/// outside paths, protected names, bad extensions, and symlinks/reparse points.
pub fn confine_file_destination(
    data_dir: &Path,
    folder: &str,
    candidate: &Path,
    allowed_extensions: &[&str],
) -> Result<PathBuf, String> {
    let root = ensure_allowed_dir(data_dir, folder)?;
    let (raw_parent, file_name) = resolve_target_parent(candidate)?;
    let name_path = Path::new(&file_name);
    reject_protected_name(name_path)?;
    let extension = name_path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !allowed_extensions
        .iter()
        .any(|allowed| extension == allowed.to_ascii_lowercase())
    {
        return Err(format!(
            "Destination {} must use an allowed extension (.{}).",
            candidate.display(),
            allowed_extensions.join(", .")
        ));
    }
    let parent = ensure_confined_parent(&root, &raw_parent)?;
    let target = parent.join(&file_name);
    if target == root || !target.starts_with(&root) {
        return Err(format!(
            "Destination is outside the allowed folder {}.",
            root.display()
        ));
    }
    if let Ok(meta) = fs::symlink_metadata(&target) {
        if is_symlink_or_reparse(&meta) {
            return Err(format!(
                "Refusing to write through a symlink or reparse point: {}",
                target.display()
            ));
        }
        if meta.is_dir() {
            return Err(format!("Destination is a directory: {}", target.display()));
        }
        let resolved =
            fs::canonicalize(&target).map_err(|e| format!("resolve {}: {e}", target.display()))?;
        if resolved == root || !resolved.starts_with(&root) {
            return Err(format!(
                "Destination is outside the allowed folder {}.",
                root.display()
            ));
        }
    }
    Ok(target)
}

/// Resolves a caller-supplied CSV export folder under `<data_dir>/exports`.
/// The folder may have no extension (the default name) or a `.csv` extension.
pub fn confine_csv_directory(data_dir: &Path, candidate: &Path) -> Result<PathBuf, String> {
    let root = ensure_allowed_dir(data_dir, "exports")?;
    let (raw_parent, file_name) = resolve_target_parent(candidate)?;
    let name_path = Path::new(&file_name);
    reject_protected_name(name_path)?;
    if let Some(ext) = name_path.extension() {
        if !ext.to_string_lossy().eq_ignore_ascii_case("csv") {
            return Err(format!(
                "CSV export folder {} must use no extension or a .csv extension.",
                candidate.display()
            ));
        }
    }
    let parent = ensure_confined_parent(&root, &raw_parent)?;
    let target = parent.join(&file_name);
    if target == root || !target.starts_with(&root) {
        return Err(format!(
            "Destination is outside the allowed folder {}.",
            root.display()
        ));
    }
    if let Ok(meta) = fs::symlink_metadata(&target) {
        if is_symlink_or_reparse(&meta) {
            return Err(format!(
                "Refusing to write through a symlink or reparse point: {}",
                target.display()
            ));
        }
        if !meta.is_dir() {
            return Err(format!(
                "Destination is not a directory: {}",
                target.display()
            ));
        }
        let resolved =
            fs::canonicalize(&target).map_err(|e| format!("resolve {}: {e}", target.display()))?;
        if resolved == root || !resolved.starts_with(&root) {
            return Err(format!(
                "Destination is outside the allowed folder {}.",
                root.display()
            ));
        }
        return Ok(resolved);
    }
    fs::create_dir(&target).map_err(|e| format!("create {}: {e}", target.display()))?;
    let resolved =
        fs::canonicalize(&target).map_err(|e| format!("resolve {}: {e}", target.display()))?;
    if resolved == root || !resolved.starts_with(&root) {
        let _ = fs::remove_dir(&target);
        return Err(format!(
            "Destination is outside the allowed folder {}.",
            root.display()
        ));
    }
    Ok(resolved)
}

fn sync_file(path: &Path) -> Result<(), String> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(|e| format!("open {} for sync: {e}", path.display()))?;
    file.sync_all()
        .map_err(|e| format!("sync {}: {e}", path.display()))
}

fn sibling_path(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(suffix);
    PathBuf::from(value)
}

fn restore_tmp_path(db_path: &Path) -> PathBuf {
    sibling_path(db_path, ".restore-tmp")
}

fn restore_old_path(db_path: &Path) -> PathBuf {
    sibling_path(db_path, ".restore-old")
}

fn restore_new_path(db_path: &Path) -> PathBuf {
    sibling_path(db_path, ".restore-new")
}

fn remove_file_if_exists(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("remove {}: {error}", path.display())),
    }
}

fn remove_wal_sidecars(db_path: &Path) -> Result<(), String> {
    for suffix in ["-wal", "-shm", "-journal"] {
        remove_file_if_exists(&sibling_path(db_path, suffix))?;
    }
    Ok(())
}

fn checkpoint_truncate(conn: &Connection, label: &str) -> Result<(), String> {
    let (busy, _log, _checkpointed): (i32, i32, i32) = conn
        .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })
        .map_err(|e| format!("checkpoint {label}: {e}"))?;
    if busy != 0 {
        return Err(format!(
            "Could not checkpoint {label}: database is busy (code {busy}). Close other writers and retry."
        ));
    }
    Ok(())
}

fn unique_temp_sibling(path: &Path, label: &str) -> PathBuf {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("file");
    parent.join(format!(
        ".{name}.{label}.{}.{}.tmp",
        std::process::id(),
        TEMP_SEQ.fetch_add(1, Ordering::Relaxed)
    ))
}

/// Copies the checkpointed live database to `.restore-old`, then atomically
/// replaces it with the validated staging file. Any failure before replace
/// leaves the live database intact.
fn commit_staged_database(db_path: &Path, staging: &Path) -> Result<(), String> {
    if db_path.is_file() {
        let live = Connection::open(db_path)
            .map_err(|e| format!("open live database for checkpoint: {e}"))?;
        live.busy_timeout(Duration::from_millis(5000))
            .map_err(|e| format!("set live busy timeout: {e}"))?;
        checkpoint_truncate(&live, "live database")?;
        drop(live);
        remove_wal_sidecars(db_path)?;
    }

    let old_path = restore_old_path(db_path);
    remove_file_if_exists(&old_path)?;
    remove_wal_sidecars(&old_path)?;
    if db_path.is_file() {
        fs::copy(db_path, &old_path)
            .map_err(|e| format!("save recovery copy {}: {e}", old_path.display()))?;
        sync_file(&old_path)?;
    }

    // A restored or reset database must never accept the old webview
    // localStorage migration again.
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    remove_file_if_exists(&data_dir.join(LOCALSTORAGE_MARKER_FILE))?;

    if let Err(error) = replace_file(staging, db_path) {
        let _ = fs::remove_file(staging);
        return Err(format!("could not replace database file: {error}"));
    }
    let _ = fs::remove_file(&old_path);
    let _ = remove_wal_sidecars(&old_path);
    Ok(())
}

/// Recovers from an interrupted restore or reset before startup migrates or
/// imports legacy data. If the live file is missing and `.restore-old` exists,
/// the old database is restored instead of initializing an empty database.
pub fn recover_interrupted_restore(db_path: &Path) -> Result<(), String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let old_path = restore_old_path(db_path);
    let new_path = restore_new_path(db_path);
    let tmp_path = restore_tmp_path(db_path);

    if db_path.is_file() {
        let _ = fs::remove_file(&tmp_path);
        let _ = remove_wal_sidecars(&tmp_path);
        let _ = fs::remove_file(&new_path);
        let _ = remove_wal_sidecars(&new_path);
        let _ = fs::remove_file(&old_path);
        let _ = remove_wal_sidecars(&old_path);
        return Ok(());
    }
    if db_path.exists() {
        return Err(format!(
            "Database path is not a file: {}",
            db_path.display()
        ));
    }

    for (candidate, is_old) in [(&old_path, true), (&new_path, false), (&tmp_path, false)] {
        match fs::symlink_metadata(candidate) {
            Ok(meta) => {
                if is_symlink_or_reparse(&meta) || !meta.is_file() {
                    if is_old {
                        return Err(format!(
                            "Cannot recover interrupted restore: {} is not a regular file.",
                            candidate.display()
                        ));
                    }
                    let _ = fs::remove_file(candidate);
                    let _ = remove_wal_sidecars(candidate);
                    continue;
                }
                match validate_database(candidate) {
                    Ok(report) if report.valid => {
                        replace_file(candidate, db_path).map_err(|e| {
                            format!("could not recover {}: {e}", candidate.display())
                        })?;
                        let _ = remove_wal_sidecars(candidate);
                        for leftover in [&old_path, &new_path, &tmp_path] {
                            if leftover != candidate {
                                let _ = fs::remove_file(leftover);
                                let _ = remove_wal_sidecars(leftover);
                            }
                        }
                        let _ = remove_wal_sidecars(db_path);
                        if let Some(parent) = db_path.parent() {
                            let _ = fs::remove_file(parent.join(LOCALSTORAGE_MARKER_FILE));
                        }
                        return Ok(());
                    }
                    _ => {
                        if is_old {
                            return Err(format!(
                                "Could not recover interrupted restore: {} failed validation.",
                                candidate.display()
                            ));
                        }
                        let _ = fs::remove_file(candidate);
                        let _ = remove_wal_sidecars(candidate);
                    }
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!("inspect {}: {error}", candidate.display()));
            }
        }
    }
    let _ = fs::remove_file(&tmp_path);
    let _ = fs::remove_file(&new_path);
    Ok(())
}

// ---------------------------------------------------------------------------
// Backup, validation, and safe restoration
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableCount {
    pub table: String,
    pub count: i64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationReport {
    pub valid: bool,
    pub integrity: String,
    pub schema_version: i64,
    pub table_counts: Vec<TableCount>,
    pub message: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReport {
    pub path: String,
    pub size_bytes: u64,
    pub schema_version: i64,
    pub table_counts: Vec<TableCount>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_epoch_secs: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub restored_from: String,
    pub safety_backup: Option<String>,
    pub schema_version: i64,
    pub table_counts: Vec<TableCount>,
}

fn all_table_counts(conn: &Connection) -> Result<Vec<TableCount>, String> {
    let mut tables = vec![
        "platforms",
        "work_sessions",
        "payouts",
        "pipeline_logs",
        "daily_targets",
        "notes",
        "weekly_schedule",
    ];
    let existing = user_tables(conn).map_err(|e| e.to_string())?;
    if existing.contains("todos") {
        tables.push("todos");
    }
    let mut out = Vec::with_capacity(tables.len());
    for table in tables {
        let count: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .map_err(|e| format!("count {table}: {e}"))?;
        out.push(TableCount {
            table: table.to_string(),
            count,
        });
    }
    Ok(out)
}

/// Validates SQLite integrity and verifies that the file contains Vantage's
/// required core tables.
pub fn validate_database(db_path: &Path) -> Result<ValidationReport, String> {
    if !db_path.is_file() {
        return Err(format!(
            "Database file does not exist: {}",
            db_path.display()
        ));
    }
    let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("cannot open {}: {e}", db_path.display()))?;
    conn.busy_timeout(Duration::from_millis(5000))
        .map_err(|e| e.to_string())?;

    let integrity: String = conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| format!("integrity_check failed on {}: {e}", db_path.display()))?;
    if integrity != "ok" {
        return Ok(ValidationReport {
            valid: false,
            integrity: integrity.clone(),
            schema_version: 0,
            table_counts: Vec::new(),
            message: format!("Database failed integrity check: {integrity}"),
        });
    }

    let tables = user_tables(&conn).map_err(|e| e.to_string())?;
    let missing: Vec<&str> = LEGACY_CORE_TABLES
        .iter()
        .copied()
        .filter(|table| !tables.contains(*table))
        .collect();
    if !missing.is_empty() {
        return Ok(ValidationReport {
            valid: false,
            integrity,
            schema_version: 0,
            table_counts: Vec::new(),
            message: format!(
                "Not a valid Vantage database (missing tables: {})",
                missing.join(", ")
            ),
        });
    }

    let version = schema_version(&conn).map_err(|e| e.to_string())?;
    let counts = all_table_counts(&conn)?;
    Ok(ValidationReport {
        valid: true,
        integrity,
        schema_version: version,
        table_counts: counts,
        message: format!("Database is healthy (schema v{version})."),
    })
}

pub fn backups_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("backups")
}

fn timestamped_backup_file_with_ext(dir: &Path, prefix: &str, ext: &str) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    let mut candidate = dir.join(format!("{prefix}-{stamp}.{ext}"));
    let mut suffix = 1;
    while candidate.exists() {
        candidate = dir.join(format!("{prefix}-{stamp}-{suffix}.{ext}"));
        suffix += 1;
    }
    candidate
}

fn timestamped_backup_file(dir: &Path, prefix: &str) -> PathBuf {
    timestamped_backup_file_with_ext(dir, prefix, "db")
}

/// Creates a WAL-safe online backup of `db_path`, validates the resulting file,
/// and returns its metadata. The destination is confined to
/// `<data_dir>/backups/` with a `.db` or `.sqlite` extension.
pub fn create_backup(db_path: &Path, dest: Option<&Path>) -> Result<BackupReport, String> {
    if !db_path.is_file() {
        return Err(format!(
            "Database file does not exist: {}",
            db_path.display()
        ));
    }
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let _lock = acquire_lock(data_dir)?;
    create_backup_locked(db_path, dest)
}

/// Creates a validated backup while the caller already holds `vantage.lock`.
/// Never acquire the lock again here: Windows file locks are not re-entrant.
pub fn create_backup_locked(db_path: &Path, dest: Option<&Path>) -> Result<BackupReport, String> {
    if !db_path.is_file() {
        return Err(format!(
            "Database file does not exist: {}",
            db_path.display()
        ));
    }
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let target = match dest {
        Some(path) => confine_file_destination(data_dir, "backups", path, &["db", "sqlite"])?,
        None => {
            let dir = ensure_allowed_dir(data_dir, "backups")?;
            timestamped_backup_file(&dir, "vantage-backup")
        }
    };
    create_backup_to(db_path, &target)
}

/// Creates a validated safety backup under `<data_dir>/backups/` with the
/// given prefix. The caller must hold `vantage.lock`.
pub fn create_safety_backup_locked(db_path: &Path, prefix: &str) -> Result<BackupReport, String> {
    if !db_path.is_file() {
        return Err(format!(
            "Database file does not exist: {}",
            db_path.display()
        ));
    }
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let dir = ensure_allowed_dir(data_dir, "backups")?;
    let target = timestamped_backup_file(&dir, prefix);
    create_backup_to(db_path, &target)
}

fn create_backup_to(db_path: &Path, target: &Path) -> Result<BackupReport, String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let staging = unique_temp_sibling(target, "backup");
    let result = (|| -> Result<ValidationReport, String> {
        let src_conn = open(db_path).map_err(|e| format!("open {}: {e}", db_path.display()))?;
        let src_counts = table_counts(&src_conn)?;
        copy_database(&src_conn, &staging)?;
        drop(src_conn);

        let validation = validate_database(&staging)
            .map_err(|err| format!("Backup validation failed: {err}"))?;
        if !validation.valid {
            return Err(format!("Backup validation failed: {}", validation.message));
        }
        let dst_conn = Connection::open_with_flags(&staging, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("verify backup counts: {e}"))?;
        let dst_counts = table_counts(&dst_conn)?;
        drop(dst_conn);
        if dst_counts != src_counts {
            return Err("Backup verification failed: row counts do not match source".into());
        }
        sync_file(&staging)?;
        replace_file(&staging, target)
            .map_err(|e| format!("move backup into place {}: {e}", target.display()))?;
        Ok(validation)
    })();

    match result {
        Ok(validation) => {
            let size_bytes = fs::metadata(target).map(|m| m.len()).unwrap_or(0);
            // Retention: keep only the most recent BACKUP_RETENTION backups.
            if let Some(parent) = target.parent() {
                let _ = prune_backups(parent, BACKUP_RETENTION);
            }
            Ok(BackupReport {
                path: target.display().to_string(),
                size_bytes,
                schema_version: validation.schema_version,
                table_counts: validation.table_counts,
            })
        }
        Err(error) => {
            let _ = fs::remove_file(&staging);
            let _ = remove_wal_sidecars(&staging);
            Err(error)
        }
    }
}

/// Creates a WAL-safe online backup of `db_path`, validates the resulting
/// plaintext database, then encrypts it into `<data_dir>/backups/` with a
/// `.db.enc` extension. The password is only used for key derivation and is
/// never written to config, logs or files.
pub fn create_encrypted_backup(
    db_path: &Path,
    dest: Option<&Path>,
    password: &str,
) -> Result<BackupReport, String> {
    if password.is_empty() {
        return Err("Backup password cannot be empty.".into());
    }
    if !db_path.is_file() {
        return Err(format!(
            "Database file does not exist: {}",
            db_path.display()
        ));
    }
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let _lock = acquire_lock(data_dir)?;
    let target = match dest {
        Some(path) => confine_file_destination(data_dir, "backups", path, &["enc"])?,
        None => {
            let dir = ensure_allowed_dir(data_dir, "backups")?;
            timestamped_backup_file_with_ext(&dir, "vantage-backup", "db.enc")
        }
    };
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let staging = unique_temp_sibling(&target, "backup");
    let encrypt_stage = unique_temp_sibling(&target, "encrypt");
    let result = (|| -> Result<ValidationReport, String> {
        let src_conn = open(db_path).map_err(|e| format!("open {}: {e}", db_path.display()))?;
        let src_counts = table_counts(&src_conn)?;
        copy_database(&src_conn, &staging)?;
        drop(src_conn);

        let validation = validate_database(&staging)
            .map_err(|err| format!("Backup validation failed: {err}"))?;
        if !validation.valid {
            return Err(format!("Backup validation failed: {}", validation.message));
        }
        let dst_conn = Connection::open_with_flags(&staging, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("verify backup counts: {e}"))?;
        let dst_counts = table_counts(&dst_conn)?;
        drop(dst_conn);
        if dst_counts != src_counts {
            return Err("Backup verification failed: row counts do not match source".into());
        }
        let plaintext = fs::read(&staging).map_err(|e| format!("read staged backup: {e}"))?;
        let encrypted = encrypt_backup_bytes(password, &plaintext)?;
        fs::write(&encrypt_stage, &encrypted)
            .map_err(|e| format!("write encrypted backup: {e}"))?;
        sync_file(&encrypt_stage)?;
        replace_file(&encrypt_stage, &target)
            .map_err(|e| format!("move encrypted backup into place {}: {e}", target.display()))?;
        Ok(validation)
    })();
    let _ = fs::remove_file(&staging);
    let _ = remove_wal_sidecars(&staging);

    match result {
        Ok(validation) => {
            let size_bytes = fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
            if let Some(parent) = target.parent() {
                let _ = prune_backups(parent, BACKUP_RETENTION);
            }
            Ok(BackupReport {
                path: target.display().to_string(),
                size_bytes,
                schema_version: validation.schema_version,
                table_counts: validation.table_counts,
            })
        }
        Err(error) => {
            let _ = fs::remove_file(&encrypt_stage);
            Err(error)
        }
    }
}

pub fn list_backups(data_dir: &Path) -> Vec<BackupEntry> {
    let dir = backups_dir(data_dir);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("db") || !path.is_file() {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let modified_epoch_secs = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        out.push(BackupEntry {
            name: path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("backup.db")
                .to_string(),
            path: path.display().to_string(),
            size_bytes: meta.len(),
            modified_epoch_secs,
        });
    }
    out.sort_by_key(|entry| std::cmp::Reverse(entry.modified_epoch_secs));
    out
}

/// Maximum number of non-safety backups retained by `prune_backups`.
pub const BACKUP_RETENTION: usize = 10;

/// Prunes old backup files directly inside `dir` (the backups folder), keeping
/// the most recent `keep` regular backups. Safety backups (names starting with
/// "pre-") are never deleted.
pub fn prune_backups(dir: &Path, keep: usize) -> Result<Vec<PathBuf>, String> {
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let keep = keep.max(1);
    let mut regular: Vec<(PathBuf, SystemTime)> = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| format!("read {}: {e}", dir.display()))? {
        let Ok(entry) = entry else {
            continue;
        };
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let name_lower = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_encrypted = name_lower.ends_with(".db.enc");
        if !is_encrypted && ext != "db" && ext != "sqlite" {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with("pre-") {
            continue;
        }
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        regular.push((path, modified));
    }
    regular.sort_by_key(|item| std::cmp::Reverse(item.1));
    let mut pruned = Vec::new();
    for (path, _) in regular.into_iter().skip(keep) {
        if fs::remove_file(&path).is_ok() {
            let _ = remove_wal_sidecars(&path);
            pruned.push(path);
        }
    }
    Ok(pruned)
}

fn validate_restore_source(db_path: &Path, backup_path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(backup_path)
        .map_err(|_| format!("Backup file not found: {}", backup_path.display()))?;
    if is_symlink_or_reparse(&meta) {
        return Err(format!(
            "Backup path must be a regular file, not a symlink or reparse point: {}",
            backup_path.display()
        ));
    }
    if !meta.is_file() {
        return Err(format!("Backup file not found: {}", backup_path.display()));
    }
    let source = fs::canonicalize(backup_path)
        .map_err(|e| format!("resolve {}: {e}", backup_path.display()))?;
    if db_path.exists() {
        let live =
            fs::canonicalize(db_path).map_err(|e| format!("resolve {}: {e}", db_path.display()))?;
        if source == live {
            return Err("Cannot restore the live Vantage database onto itself.".into());
        }
    } else if backup_path == db_path {
        return Err("Cannot restore the live Vantage database onto itself.".into());
    }
    Ok(())
}

/// Safely restores `db_path` from `backup_path`:
/// 1. Holds the exclusive `vantage.lock` so an active CLI session blocks it.
/// 2. Validates `backup_path` (integrity + Vantage tables) before touching anything.
/// 3. Creates a pre-restore safety backup of the current database.
/// 4. Copies into a staging file, migrates, checkpoints, and verifies integrity.
/// 5. Atomically swaps staging into `db_path`; `.restore-old` is kept until commit.
pub fn restore_backup(db_path: &Path, backup_path: &Path) -> Result<RestoreReport, String> {
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let _lock = acquire_lock(data_dir)?;
    validate_restore_source(db_path, backup_path)?;
    let check = validate_database(backup_path)?;
    if !check.valid {
        return Err(format!("Cannot restore invalid backup: {}", check.message));
    }
    restore_from_validated_file(db_path, backup_path, backup_path.display().to_string())
}

/// Restores `db_path` from an already validated plaintext SQLite file while
/// the caller holds `vantage.lock`.
fn restore_from_validated_file(
    db_path: &Path,
    source_path: &Path,
    restored_from: String,
) -> Result<RestoreReport, String> {
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let safety_backup = if db_path.is_file() {
        let dir = backups_dir(data_dir);
        fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
        let safety_path = timestamped_backup_file(&dir, "pre-restore");
        let report = create_backup_to(db_path, &safety_path)?;
        Some(report.path)
    } else {
        None
    };

    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }

    let staging = restore_tmp_path(db_path);
    remove_file_if_exists(&staging)?;
    remove_wal_sidecars(&staging)?;

    let stage_result = (|| -> Result<ValidationReport, String> {
        let src_conn = Connection::open_with_flags(source_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("open backup {}: {e}", source_path.display()))?;
        copy_database(&src_conn, &staging)?;
        drop(src_conn);

        let staged_conn = open(&staging).map_err(|e| format!("open staged db: {e}"))?;
        migrate(&staged_conn)?;
        checkpoint_truncate(&staged_conn, "staged database")?;
        let _: String = staged_conn
            .query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))
            .map_err(|e| format!("finalize staged db journal: {e}"))?;
        drop(staged_conn);
        remove_wal_sidecars(&staging)?;

        let verified = validate_database(&staging)?;
        if !verified.valid {
            return Err(format!(
                "Staged restore failed validation: {}",
                verified.message
            ));
        }
        Ok(verified)
    })();

    let verified = match stage_result {
        Ok(v) => v,
        Err(err) => {
            let _ = fs::remove_file(&staging);
            let _ = remove_wal_sidecars(&staging);
            return Err(err);
        }
    };

    if let Err(err) = commit_staged_database(db_path, &staging) {
        let _ = fs::remove_file(&staging);
        let _ = remove_wal_sidecars(&staging);
        return Err(err);
    }

    // Re-open once in WAL mode so subsequent connections see a clean WAL db.
    let live_conn = open(db_path).map_err(|e| format!("reopen restored db: {e}"))?;
    drop(live_conn);

    Ok(RestoreReport {
        restored_from,
        safety_backup,
        schema_version: verified.schema_version,
        table_counts: verified.table_counts,
    })
}

/// Decrypts `backup_path` to a temporary file, validates it with
/// `PRAGMA integrity_check`, writes a `pre-restore` safety backup, then swaps
/// it into place. A wrong password fails before anything is touched.
pub fn restore_encrypted_backup(
    db_path: &Path,
    backup_path: &Path,
    password: &str,
) -> Result<RestoreReport, String> {
    if password.is_empty() {
        return Err("Backup password cannot be empty.".into());
    }
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let _lock = acquire_lock(data_dir)?;
    validate_restore_source(db_path, backup_path)?;
    let encrypted = fs::read(backup_path)
        .map_err(|e| format!("Could not read backup {}: {e}", backup_path.display()))?;
    let plaintext = decrypt_backup_bytes(password, &encrypted)?;

    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let decrypted = unique_temp_sibling(db_path, "decrypt-restore");
    let result = (|| -> Result<RestoreReport, String> {
        fs::write(&decrypted, &plaintext).map_err(|e| format!("write decrypted backup: {e}"))?;
        let check = validate_database(&decrypted)
            .map_err(|err| format!("Cannot restore decrypted backup: {err}"))?;
        if !check.valid {
            return Err(format!("Cannot restore invalid backup: {}", check.message));
        }
        restore_from_validated_file(db_path, &decrypted, backup_path.display().to_string())
    })();
    let _ = fs::remove_file(&decrypted);
    let _ = remove_wal_sidecars(&decrypted);
    result
}

#[derive(Debug)]
pub struct ResetDatabaseReport {
    pub schema_version: i64,
    pub safety_backup: Option<String>,
}

/// Holds the exclusive lock, writes a mandatory safety backup when the live
/// database exists, stages a fresh database, and atomically swaps it into place.
pub fn reset_database(db_path: &Path) -> Result<ResetDatabaseReport, String> {
    let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
    let _lock = acquire_lock(data_dir)?;
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }

    let safety_backup = if db_path.is_file() {
        let dir = backups_dir(data_dir);
        fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
        let safety_path = timestamped_backup_file(&dir, "pre-reset");
        let report = create_backup_to(db_path, &safety_path)?;
        if !Path::new(&report.path).is_file() {
            return Err("Safety backup was not written; workspace reset aborted.".into());
        }
        Some(report.path)
    } else {
        None
    };

    let staging = restore_tmp_path(db_path);
    remove_file_if_exists(&staging)?;
    remove_wal_sidecars(&staging)?;
    let stage_result = (|| -> Result<InitReport, String> {
        let init = initialize(&staging)?;
        let staged_conn = open(&staging).map_err(|e| format!("open staged db: {e}"))?;
        checkpoint_truncate(&staged_conn, "staged database")?;
        let _: String = staged_conn
            .query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))
            .map_err(|e| format!("finalize staged db journal: {e}"))?;
        drop(staged_conn);
        remove_wal_sidecars(&staging)?;
        let verified = validate_database(&staging)?;
        if !verified.valid {
            return Err(format!(
                "Fresh reset database failed validation: {}",
                verified.message
            ));
        }
        Ok(init)
    })();

    let init = match stage_result {
        Ok(init) => init,
        Err(err) => {
            let _ = fs::remove_file(&staging);
            let _ = remove_wal_sidecars(&staging);
            return Err(err);
        }
    };

    if let Err(err) = commit_staged_database(db_path, &staging) {
        let _ = fs::remove_file(&staging);
        let _ = remove_wal_sidecars(&staging);
        return Err(err);
    }

    Ok(ResetDatabaseReport {
        schema_version: init.schema_version,
        safety_backup,
    })
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

#[cfg(test)]
pub(crate) fn unique_temp_dir(label: &str) -> PathBuf {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let dir = std::env::temp_dir().join(format!(
        "vantage-test-{}-{}-{}",
        std::process::id(),
        label,
        SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("project root")
            .to_path_buf()
    }

    /// Emulates a database created by an older Vantage release: the baseline
    /// schema plus data, with no migration history.
    fn legacy_fixture(path: &Path, with_blocker: bool) {
        let conn = Connection::open(path).expect("legacy open");
        conn.execute_batch(MIGRATIONS[0].sql).expect("baseline");
        if with_blocker {
            conn.execute_batch(MIGRATIONS[1].sql).expect("blocker");
            conn.execute_batch(MIGRATIONS[2].sql).expect("view");
            conn.execute_batch(
                "DROP TABLE IF EXISTS weekly_schedule; DROP TABLE IF EXISTS app_meta;",
            )
            .expect("drop later tables");
        }
        conn.execute_batch(
            "INSERT INTO platforms (id, status) VALUES ('outlier', 'active');
             INSERT INTO work_sessions (platform_id, started_at, duration_mins, focus_mode, notes)
                VALUES ('outlier', '2026-01-02 09:00:00', 90, 0, 'legacy session');
             INSERT INTO payouts (platform_id, paid_at, amount_usd, settled_inr)
                VALUES ('outlier', '2026-01-03 10:00:00', 25.5, 2100.0);
             INSERT INTO pipeline_logs (log_date, metric, count) VALUES ('2026-01-02', 'applications', 4);
             UPDATE daily_targets SET target = 9 WHERE metric = 'applications';
             INSERT INTO notes (note_type, source, platform_id, title, body_md, created_at)
                VALUES ('manual', 'cli', 'outlier', 'Legacy rubric', 'keep the handshake todo', '2026-01-02 09:30:00');",
        )
        .expect("legacy data");
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |row| row.get(0)).expect("count")
    }

    #[test]
    fn embedded_migrations_match_the_shared_directory() {
        let dir = repo_root().join("migrations");
        let mut on_disk: Vec<(i64, String, String)> = fs::read_dir(&dir)
            .expect("migrations dir")
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sql"))
            .map(|entry| {
                let path = entry.path();
                let version: i64 = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .and_then(|name| name.split('_').next())
                    .and_then(|prefix| prefix.parse().ok())
                    .expect("numeric migration prefix");
                let stem = path.file_stem().unwrap().to_string_lossy().to_string();
                (version, stem, fs::read_to_string(&path).unwrap())
            })
            .collect();
        on_disk.sort_by_key(|(version, _, _)| *version);

        let embedded: Vec<(i64, String, String)> = MIGRATIONS
            .iter()
            .map(|m| (m.version, m.name.to_string(), m.sql.to_string()))
            .collect();
        assert_eq!(
            embedded, on_disk,
            "Rust must embed the shared migrations verbatim"
        );
    }

    #[test]
    fn query_indexes_survive_the_money_migration() {
        let dir = unique_temp_dir("indexes");
        let path = dir.join(DB_FILE);
        initialize(&path).expect("init");
        let conn = open(&path).unwrap();

        let names: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        for expected in [
            "idx_work_sessions_cover",
            "idx_work_sessions_started",
            "idx_payouts_platform",
            "idx_notes_type",
        ] {
            assert!(
                names.iter().any(|name| name == expected),
                "missing {expected}: {names:?}"
            );
        }
        assert_eq!(schema_version(&conn).unwrap(), latest_version());
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM work_sessions"), 0);
    }

    #[test]
    fn fresh_install_creates_schema_defaults_and_fts_once() {
        let dir = unique_temp_dir("fresh");
        let path = dir.join(DB_FILE);

        let report = initialize(&path).expect("initialize");
        assert_eq!(report.schema_version, latest_version());
        assert!(path.is_file(), "database file should be created");

        let conn = open(&path).expect("open");
        assert_eq!(schema_version(&conn).unwrap(), latest_version());
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM platforms"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM daily_targets"), 3);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM weekly_schedule"), 7);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM work_sessions"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM payouts"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM notes"), 0);
        assert_eq!(
            conn.query_row(
                "SELECT target FROM daily_targets WHERE metric='applications'",
                [],
                |r| { r.get::<_, i64>(0) }
            )
            .unwrap(),
            15
        );
        assert_eq!(
            conn.query_row("SELECT COUNT(*) FROM platform_rates", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0,
            "platform_rates view must exist but be empty on fresh install"
        );
        conn.execute(
            "INSERT INTO notes (note_type, source, title, body_md, created_at)
             VALUES ('manual', 'test', 'FTS probe', 'searchable payload', '2026-01-01 00:00:00')",
            [],
        )
        .unwrap();
        let hits: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH 'searchable'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hits, 1, "notes_fts must be populated by the trigger");
        drop(conn);

        // Repeated initialisation must not duplicate or reset anything.
        initialize(&path).expect("re-initialize");
        let conn = open(&path).expect("open again");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM platforms"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM daily_targets"), 3);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM weekly_schedule"), 7);
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM schema_migrations"),
            latest_version()
        );
    }

    #[test]
    fn legacy_database_is_imported_with_backup_and_data_intact() {
        let old_dir = unique_temp_dir("legacy-src");
        let new_dir = old_dir.join("Vantage");
        let source = old_dir.join(LEGACY_DB_FILE);
        legacy_fixture(&source, false);

        let report = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(
            report.outcome,
            LegacyOutcome::Migrated,
            "{:?}",
            report.message
        );

        let backups: Vec<PathBuf> = fs::read_dir(&old_dir)
            .unwrap()
            .filter_map(|entry| entry.ok().map(|e| e.path()))
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("me.db.backup-"))
            })
            .collect();
        assert_eq!(backups.len(), 1, "the source must be backed up once");

        let dest = new_dir.join(DB_FILE);
        let conn = open(&dest).expect("open migrated");
        assert_eq!(schema_version(&conn).unwrap(), latest_version());
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM work_sessions"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM payouts"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pipeline_logs"), 1);
        assert_eq!(
            conn.query_row(
                "SELECT target FROM daily_targets WHERE metric='applications'",
                [],
                |r| { r.get::<_, i64>(0) }
            )
            .unwrap(),
            9,
            "user edits to targets must survive"
        );
        let hits: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH 'handshake'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hits, 1, "the migrated FTS index must stay searchable");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM weekly_schedule"), 7);
        drop(conn);

        // The source is untouched: same rows, still no migration history.
        let source_conn = Connection::open(&source).unwrap();
        assert_eq!(count(&source_conn, "SELECT COUNT(*) FROM notes"), 1);
        assert_eq!(schema_version(&source_conn).unwrap(), 0);
        assert!(!has_column(&source_conn, "platforms", "blocker").unwrap());
        drop(source_conn);

        // Idempotent: a second run reports the import instead of copying again.
        let again = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(again.outcome, LegacyOutcome::AlreadyImported);
        let backups_after = fs::read_dir(&old_dir)
            .unwrap()
            .filter_map(|entry| entry.ok().map(|e| e.path()))
            .filter(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("me.db.backup-"))
            })
            .count();
        assert_eq!(
            backups_after, 1,
            "second run must not create another backup"
        );
        let conn = open(&dest).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM notes"), 1);
    }

    #[test]
    fn goals_migration_adds_tables_and_preserves_payouts() {
        let dir = unique_temp_dir("goals-migration");
        let path = dir.join(DB_FILE);
        {
            let conn = open(&path).unwrap();
            conn.execute_batch(HISTORY_DDL).unwrap();
            for migration in MIGRATIONS.iter().take_while(|m| m.version <= 11) {
                conn.execute_batch(migration.sql).unwrap();
                conn.execute(
                    "INSERT INTO schema_migrations (version, name, applied_at)
                     VALUES (?1, ?2, datetime('now'))",
                    params![migration.version, migration.name],
                )
                .unwrap();
            }
            conn.execute(
                "INSERT INTO platforms (id, status) VALUES ('p1', 'active')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO payouts (platform_id, paid_at, amount_usd_cents, settled_inr_paise)
                 VALUES ('p1', '2026-01-02 10:00:00', 1000, 83000)",
                [],
            )
            .unwrap();
            assert_eq!(schema_version(&conn).unwrap(), 11);
            assert!(!user_tables(&conn).unwrap().contains("earnings_goals"));
        }

        let report = initialize(&path).expect("upgrade to the goals migration");
        assert_eq!(report.schema_version, latest_version());
        let conn = open(&path).unwrap();
        let tables = user_tables(&conn).unwrap();
        assert!(tables.contains("earnings_goals"));
        assert!(tables.contains("recurring_bills"));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM payouts"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM earnings_goals"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM recurring_bills"), 0);
        let goal_columns: Vec<String> = conn
            .prepare("PRAGMA table_info(earnings_goals)")
            .unwrap()
            .query_map([], |row| row.get(1))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        for column in ["month", "target_amount", "currency", "updated_at"] {
            assert!(
                goal_columns.iter().any(|name| name == column),
                "missing earnings_goals.{column}"
            );
        }
        let bill_columns: Vec<String> = conn
            .prepare("PRAGMA table_info(recurring_bills)")
            .unwrap()
            .query_map([], |row| row.get(1))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        for column in ["id", "name", "amount", "currency", "due_day", "active"] {
            assert!(
                bill_columns.iter().any(|name| name == column),
                "missing recurring_bills.{column}"
            );
        }
    }

    #[test]
    fn rate_card_migration_preserves_existing_platforms() {
        let dir = unique_temp_dir("rate-card-migration");
        let path = dir.join(DB_FILE);
        {
            let conn = open(&path).unwrap();
            conn.execute_batch(HISTORY_DDL).unwrap();
            for migration in MIGRATIONS.iter().take_while(|m| m.version <= 10) {
                conn.execute_batch(migration.sql).unwrap();
                conn.execute(
                    "INSERT INTO schema_migrations (version, name, applied_at)
                     VALUES (?1, ?2, datetime('now'))",
                    params![migration.version, migration.name],
                )
                .unwrap();
            }
            conn.execute(
                "INSERT INTO platforms (id, status, next_action) VALUES ('outlier', 'active', 'Ship it')",
                [],
            )
            .unwrap();
            assert_eq!(schema_version(&conn).unwrap(), 10);
            assert!(!has_column(&conn, "platforms", "rate_card_notes").unwrap());
        }

        let report = initialize(&path).expect("upgrade to the rate-card migration");
        assert_eq!(report.schema_version, latest_version());
        let conn = open(&path).unwrap();
        for column in [
            "agreed_rate_currency",
            "agreed_rate_amount",
            "agreed_rate_unit",
            "rate_card_notes",
        ] {
            assert!(
                has_column(&conn, "platforms", column).unwrap(),
                "missing {column}"
            );
        }
        let row: (
            String,
            String,
            Option<String>,
            Option<f64>,
            Option<String>,
            Option<String>,
        ) = conn
            .query_row(
                "SELECT id, next_action, agreed_rate_currency, agreed_rate_amount,
                        agreed_rate_unit, rate_card_notes
                 FROM platforms WHERE id = 'outlier'",
                [],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(row.0, "outlier");
        assert_eq!(row.1, "Ship it");
        assert_eq!(row.2, None);
        assert_eq!(row.3, None);
        assert_eq!(row.4, None);
        assert_eq!(row.5, None);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM platforms"), 1);
    }

    #[test]
    fn legacy_database_with_blocker_is_baselined_at_version_two() {
        let old_dir = unique_temp_dir("legacy-blocker");
        let new_dir = old_dir.join("Vantage");
        let source = old_dir.join(LEGACY_DB_FILE);
        legacy_fixture(&source, true);

        let report = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(
            report.outcome,
            LegacyOutcome::Migrated,
            "{:?}",
            report.message
        );
        let conn = open(&new_dir.join(DB_FILE)).unwrap();
        assert_eq!(schema_version(&conn).unwrap(), latest_version());
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM notes"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM weekly_schedule"), 7);
    }

    #[test]
    fn legacy_import_keeps_user_timetable_edits() {
        let old_dir = unique_temp_dir("legacy-schedule");
        let new_dir = old_dir.join("Vantage");
        let source = old_dir.join(LEGACY_DB_FILE);
        legacy_fixture(&source, false);
        {
            let conn = Connection::open(&source).unwrap();
            conn.execute_batch(
                "CREATE TABLE weekly_schedule (
                    day_idx INTEGER PRIMARY KEY, day_name TEXT NOT NULL, category TEXT NOT NULL,
                    block_mins INTEGER NOT NULL, share_pct INTEGER NOT NULL, focus_plan TEXT NOT NULL,
                    suggested_platforms TEXT NOT NULL DEFAULT '[]',
                    app_target INTEGER NOT NULL DEFAULT 0, proposal_target INTEGER NOT NULL DEFAULT 0);
                 INSERT INTO weekly_schedule VALUES (0, 'Mon', 'review', 45, 5, 'my own plan', '[]', 0, 0);",
            )
            .unwrap();
        }

        let report = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(
            report.outcome,
            LegacyOutcome::Migrated,
            "{:?}",
            report.message
        );
        let conn = open(&new_dir.join(DB_FILE)).unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT focus_plan FROM weekly_schedule WHERE day_idx = 0",
                [],
                |r| { r.get::<_, String>(0) }
            )
            .unwrap(),
            "my own plan"
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM weekly_schedule"), 7);
    }

    #[test]
    fn empty_history_table_is_baselined_instead_of_replaying_migrations() {
        let dir = unique_temp_dir("empty-history");
        let path = dir.join(DB_FILE);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(MIGRATIONS[0].sql).unwrap();
            conn.execute_batch(MIGRATIONS[1].sql).unwrap();
            conn.execute_batch(HISTORY_DDL).unwrap();
            conn.execute_batch(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Kept', 'body', '2026-01-01 00:00:00');",
            )
            .unwrap();
        }

        let report = initialize(&path).expect("baseline instead of replaying");
        assert_eq!(report.schema_version, latest_version());
        let conn = open(&path).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM notes"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM weekly_schedule"), 7);
    }

    #[test]
    fn database_that_applied_old_0005_gets_the_workspace_tables_back() {
        // A development build applied 0005 before it created the workspace
        // tables. 0.2.0 then failed on `ALTER TABLE workspace_profile`.
        let dir = unique_temp_dir("workspace-repair");
        let path = dir.join(DB_FILE);
        {
            let conn = open(&path).unwrap();
            conn.execute_batch(HISTORY_DDL).unwrap();
            for (index, migration) in MIGRATIONS.iter().take(6).enumerate() {
                let sql = if index == 4 {
                    MIGRATIONS[4]
                        .sql
                        .split("-- First-run")
                        .next()
                        .expect("onboarding statements")
                } else {
                    migration.sql
                };
                conn.execute_batch(sql).unwrap();
                conn.execute(
                    "INSERT INTO schema_migrations (version, name, applied_at)
                     VALUES (?1, ?2, datetime('now'))",
                    params![migration.version, migration.name],
                )
                .unwrap();
            }
            assert!(!user_tables(&conn).unwrap().contains("workspace_profile"));
        }

        let report = initialize(&path).expect("0.2.0 must repair the missing tables");
        assert_eq!(report.schema_version, latest_version());
        let conn = open(&path).unwrap();
        assert!(has_column(&conn, "workspace_profile", "currency").unwrap());
        assert!(has_column(&conn, "workspace_profile", "energy_matrix").unwrap());
        assert!(has_column(&conn, "workspace_sites", "target_rate_minor").unwrap());
        assert!(has_column(&conn, "user_preferences", "operator_pin_verifier").unwrap());
    }

    #[test]
    fn legacy_import_preserves_destination_and_recovers_after_failure() {
        let old_dir = unique_temp_dir("legacy-recover-src");
        let new_dir = old_dir.join("Vantage");
        let source = old_dir.join(LEGACY_DB_FILE);
        fs::create_dir_all(&new_dir).unwrap();
        let stale = new_dir.join(format!(".{DB_FILE}.legacy-crashed.tmp"));
        let stale_bytes = b"leftover from a crashed import".to_vec();
        fs::write(&stale, &stale_bytes).unwrap();
        fs::write(&source, b"not a database").unwrap();

        let failed = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(failed.outcome, LegacyOutcome::Failed);
        assert!(!new_dir.join(DB_FILE).exists());
        assert_eq!(
            fs::read(&stale).unwrap(),
            stale_bytes,
            "unrelated temp files must not be deleted"
        );
        let temps: Vec<String> = fs::read_dir(&new_dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .filter(|name| name.starts_with(&format!(".{DB_FILE}.legacy-")))
            .collect();
        assert_eq!(
            temps,
            vec![format!(".{DB_FILE}.legacy-crashed.tmp")],
            "only this attempt's unique temp file is cleaned"
        );

        fs::remove_file(&source).unwrap();
        legacy_fixture(&source, false);
        let retried = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(
            retried.outcome,
            LegacyOutcome::Migrated,
            "{:?}",
            retried.message
        );
        let conn = open(&new_dir.join(DB_FILE)).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM notes"), 1);
        drop(conn);
        assert_eq!(
            fs::read(&stale).unwrap(),
            stale_bytes,
            "a later successful run leaves unrelated files alone"
        );

        // A destination without the legacy marker must be preserved, not
        // overwritten or deleted, even when an import is attempted.
        let old_conflict = unique_temp_dir("legacy-existing-src");
        let new_conflict = unique_temp_dir("legacy-existing-dest");
        let conflict_source = old_conflict.join(LEGACY_DB_FILE);
        legacy_fixture(&conflict_source, false);
        let dest = new_conflict.join(DB_FILE);
        initialize(&dest).expect("existing destination without marker");
        {
            let conn = open(&dest).unwrap();
            conn.execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Existing destination', 'keep me', datetime('now'))",
                [],
            )
            .unwrap();
        }
        let dest_before = fs::read(&dest).unwrap();
        let source_before = fs::read(&conflict_source).unwrap();
        let conflict = migrate_legacy(&new_conflict, &old_conflict);
        assert_eq!(conflict.outcome, LegacyOutcome::Conflict);
        assert!(conflict.message.unwrap().contains("untouched"));
        assert_eq!(fs::read(&dest).unwrap(), dest_before);
        assert_eq!(fs::read(&conflict_source).unwrap(), source_before);
        let conn = open(&dest).unwrap();
        assert_eq!(
            count(
                &conn,
                "SELECT COUNT(*) FROM notes WHERE title = 'Existing destination'"
            ),
            1
        );
    }

    #[test]
    fn existing_destination_and_legacy_source_report_a_conflict() {
        let old_dir = unique_temp_dir("conflict-src");
        let new_dir = unique_temp_dir("conflict-dest");
        legacy_fixture(&old_dir.join(LEGACY_DB_FILE), false);
        let dest = new_dir.join(DB_FILE);
        initialize(&dest).expect("destination");
        let dest_before = fs::read(&dest).unwrap();
        let source_before = fs::read(old_dir.join(LEGACY_DB_FILE)).unwrap();

        let report = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(report.outcome, LegacyOutcome::Conflict);
        assert!(report.message.unwrap().contains("untouched"));
        assert_eq!(
            fs::read(&dest).unwrap(),
            dest_before,
            "destination must not change"
        );
        assert_eq!(
            fs::read(old_dir.join(LEGACY_DB_FILE)).unwrap(),
            source_before,
            "source must not change"
        );
    }

    #[test]
    fn corrupt_legacy_database_fails_without_losing_data() {
        let old_dir = unique_temp_dir("corrupt");
        let new_dir = old_dir.join("Vantage");
        let source = old_dir.join(LEGACY_DB_FILE);
        let garbage = b"this is definitely not a sqlite database".to_vec();
        fs::write(&source, &garbage).unwrap();

        let report = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(report.outcome, LegacyOutcome::Failed);
        assert!(report.message.as_ref().unwrap().contains("left untouched"));
        assert!(
            !new_dir.join(DB_FILE).exists(),
            "no half-written database is left"
        );
        assert_eq!(
            fs::read(&source).unwrap(),
            garbage,
            "source bytes preserved"
        );
    }

    #[test]
    fn unrecognised_legacy_database_is_refused() {
        let old_dir = unique_temp_dir("foreign");
        let new_dir = old_dir.join("Vantage");
        let source = old_dir.join(LEGACY_DB_FILE);
        {
            let conn = Connection::open(&source).unwrap();
            conn.execute_batch("CREATE TABLE somebody_elses (id INTEGER PRIMARY KEY);")
                .unwrap();
        }

        let report = migrate_legacy(&new_dir, &old_dir);
        assert_eq!(report.outcome, LegacyOutcome::Failed);
        assert!(
            report
                .message
                .unwrap()
                .contains("does not look like a Vantage database"),
            "the failure must explain why"
        );
        assert!(!new_dir.join(DB_FILE).exists());
    }

    #[test]
    fn unrecognised_existing_database_is_not_modified() {
        let dir = unique_temp_dir("foreign-dest");
        let path = dir.join(DB_FILE);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("CREATE TABLE somebody_elses (id INTEGER PRIMARY KEY);")
                .unwrap();
        }
        let error = initialize(&path).expect_err("must refuse");
        assert!(error.contains("unrecognised database"), "{error}");
        let conn = Connection::open(&path).unwrap();
        let tables = user_tables(&conn).unwrap();
        assert!(tables.contains("somebody_elses"));
        assert_eq!(
            schema_version(&conn).unwrap(),
            0,
            "no migration history written"
        );
    }

    #[test]
    fn corrupted_database_reports_a_clear_error() {
        let dir = unique_temp_dir("corrupt-dest");
        let path = dir.join(DB_FILE);
        fs::write(&path, b"not sqlite at all").unwrap();
        let error = initialize(&path).expect_err("must fail");
        assert!(error.contains("Vantage database"), "{error}");
        assert_eq!(fs::read(&path).unwrap(), b"not sqlite at all".to_vec());
    }

    #[test]
    fn legacy_config_is_copied_only_when_missing() {
        let old_dir = unique_temp_dir("config-src");
        let new_dir = old_dir.join("Vantage");
        fs::write(
            old_dir.join(CONFIG_FILE),
            br#"{"model_path":"D:\\models\\m.gguf"}"#,
        )
        .unwrap();

        copy_legacy_config(&new_dir, &old_dir);
        let copied = fs::read_to_string(new_dir.join(CONFIG_FILE)).unwrap();
        assert!(copied.contains("m.gguf"));

        fs::write(new_dir.join(CONFIG_FILE), br#"{"model_path":"keep me"}"#).unwrap();
        copy_legacy_config(&new_dir, &old_dir);
        assert_eq!(
            fs::read_to_string(new_dir.join(CONFIG_FILE)).unwrap(),
            r#"{"model_path":"keep me"}"#
        );
    }

    #[test]
    fn create_backup_and_validate_database_with_live_wal() {
        let dir = unique_temp_dir("backup-wal");
        let db_path = dir.join(DB_FILE);
        initialize(&db_path).expect("init");

        // Keep an open WAL writer while backing up.
        let writer = open(&db_path).expect("open writer");
        writer
            .execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'WAL Note', 'visible in backup', datetime('now'))",
                [],
            )
            .expect("insert note");

        let report = create_backup(&db_path, None).expect("backup with live WAL");
        let backup_path = PathBuf::from(&report.path);
        assert!(backup_path.is_file());
        assert_eq!(report.schema_version, latest_version());

        let validation = validate_database(&backup_path).expect("validate backup");
        assert!(validation.valid);
        assert_eq!(validation.integrity, "ok");
        let notes_count = validation
            .table_counts
            .iter()
            .find(|t| t.table == "notes")
            .expect("notes count")
            .count;
        assert_eq!(notes_count, 1);

        let listed = list_backups(&dir);
        assert_eq!(listed.len(), 1);

        drop(writer);

        let bad = dir.join("corrupt.db");
        fs::write(&bad, b"corrupt bytes").unwrap();
        assert!(validate_database(&bad).is_err());
    }

    #[test]
    fn encrypted_backup_round_trip_wrong_password_and_prune() {
        // (a) encrypt -> decrypt round-trip matches original bytes exactly.
        let plain: Vec<u8> = b"SQLite format 3\0"
            .repeat(40)
            .into_iter()
            .chain((0..=255u8).cycle().take(517))
            .collect();
        let encrypted = encrypt_backup_bytes("correct horse battery", &plain).expect("encrypt");
        assert_ne!(encrypted, plain);
        assert!(encrypted.starts_with(ENC_MAGIC));
        assert_eq!(
            decrypt_backup_bytes("correct horse battery", &encrypted).expect("decrypt"),
            plain
        );
        // Wrong password and tampering fail authentication.
        assert!(decrypt_backup_bytes("wrong password", &encrypted).is_err());
        let mut tampered = encrypted.clone();
        let last = tampered.len() - 1;
        tampered[last] ^= 0x01;
        assert!(decrypt_backup_bytes("correct horse battery", &tampered).is_err());
        assert!(encrypt_backup_bytes("", &plain).is_err());

        // (b) encrypted backup/restore flow: wrong password must fail cleanly
        // without touching vantage.db or creating a safety backup.
        let dir = unique_temp_dir("enc-backup");
        let db_path = dir.join(DB_FILE);
        initialize(&db_path).expect("init");
        {
            let conn = open(&db_path).expect("open");
            conn.execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Snapshot 1', 'original', datetime('now'))",
                [],
            )
            .unwrap();
        }
        let report =
            create_encrypted_backup(&db_path, None, "vault-pass-1").expect("encrypt backup");
        let enc_path = PathBuf::from(&report.path);
        assert!(enc_path.is_file());
        assert_eq!(report.path, enc_path.display().to_string());
        assert!(report.path.ends_with(".db.enc"));
        let raw = fs::read(&enc_path).unwrap();
        assert!(raw.starts_with(ENC_MAGIC));
        assert!(!raw.starts_with(b"SQLite format 3"));

        {
            let conn = open(&db_path).expect("open");
            conn.execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Post-snapshot', 'later', datetime('now'))",
                [],
            )
            .unwrap();
        }
        let live_before = fs::read(&db_path).expect("read live");
        let backups_before = fs::read_dir(dir.join("backups")).unwrap().count();
        let err = restore_encrypted_backup(&db_path, &enc_path, "wrong-pass")
            .expect_err("wrong password must fail");
        assert!(
            err.to_lowercase().contains("password") || err.to_lowercase().contains("corrupt"),
            "{err}"
        );
        assert_eq!(
            fs::read(&db_path).unwrap(),
            live_before,
            "live DB untouched"
        );
        assert_eq!(
            fs::read_dir(dir.join("backups")).unwrap().count(),
            backups_before,
            "wrong password must not create a safety backup"
        );

        let restored =
            restore_encrypted_backup(&db_path, &enc_path, "vault-pass-1").expect("restore");
        let safety = PathBuf::from(restored.safety_backup.expect("pre-restore safety backup"));
        assert!(safety.is_file());
        {
            let conn = open(&db_path).expect("open restored");
            let titles: Vec<String> = conn
                .prepare("SELECT title FROM notes")
                .unwrap()
                .query_map([], |r| r.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            assert_eq!(titles, vec!["Snapshot 1"]);
        }
        {
            let conn = open(&safety).expect("open safety backup");
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 2, "safety backup keeps both pre-restore notes");
        }

        // Prune must treat .db.enc as backups and never delete pre-* safety files.
        let prune_dir = dir.join("prune-test");
        fs::create_dir_all(&prune_dir).unwrap();
        let set_mtime = |path: &Path, secs: u64| {
            let file = OpenOptions::new().write(true).open(path).unwrap();
            file.set_modified(UNIX_EPOCH + Duration::from_secs(secs))
                .unwrap();
        };
        let safety_enc = prune_dir.join("pre-restore-old.db.enc");
        fs::write(&safety_enc, b"keep").unwrap();
        set_mtime(&safety_enc, 1);
        for i in 0..3u64 {
            let path = prune_dir.join(format!("vantage-backup-{}.db.enc", 1000 + i));
            fs::write(&path, b"x").unwrap();
            set_mtime(&path, 1000 + i);
        }
        let old_db = prune_dir.join("vantage-backup-999.db");
        fs::write(&old_db, b"x").unwrap();
        set_mtime(&old_db, 999);
        let pruned = prune_backups(&prune_dir, 2).expect("prune");
        assert_eq!(pruned.len(), 2, "4 regular backups with keep=2 prunes 2");
        assert!(
            safety_enc.is_file(),
            "pre-restore .db.enc safety backup is kept"
        );
        assert!(prune_dir.join("vantage-backup-1002.db.enc").is_file());
        assert!(prune_dir.join("vantage-backup-1001.db.enc").is_file());
        assert!(!prune_dir.join("vantage-backup-1000.db.enc").exists());
        assert!(!old_db.exists());
    }

    #[test]
    fn restore_backup_preserves_safety_backup_and_rejects_corrupt_files() {
        let dir = unique_temp_dir("restore-safe");
        let db_path = dir.join(DB_FILE);
        initialize(&db_path).expect("init");

        {
            let conn = open(&db_path).expect("open");
            conn.execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Snapshot 1', 'original', datetime('now'))",
                [],
            )
            .unwrap();
        }

        let snap = create_backup(&db_path, None).expect("snapshot 1");
        let snap_path = PathBuf::from(&snap.path);

        // Mutate live database after snapshot.
        {
            let conn = open(&db_path).expect("open");
            conn.execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Post-snapshot', 'later', datetime('now'))",
                [],
            )
            .unwrap();
        }

        // Corrupt restore candidate must be rejected without touching live DB.
        let corrupt = dir.join("bad-backup.db");
        fs::write(&corrupt, b"not a database").unwrap();
        assert!(restore_backup(&db_path, &corrupt).is_err());
        {
            let conn = open(&db_path).expect("open");
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 2, "live DB untouched after rejected restore");
        }

        // Valid restore replaces live DB with snapshot 1 and keeps a pre-restore safety backup.
        let restored = restore_backup(&db_path, &snap_path).expect("restore snapshot 1");
        let safety = PathBuf::from(restored.safety_backup.expect("safety backup created"));
        assert!(safety.is_file());

        let conn = open(&db_path).expect("open restored");
        let titles: Vec<String> = conn
            .prepare("SELECT title FROM notes")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(titles, vec!["Snapshot 1"]);

        // Safety backup still holds both notes from before restore.
        let safety_conn = open(&safety).expect("open safety backup");
        let safety_count: i64 = safety_conn
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(safety_count, 2);
    }

    #[test]
    fn restore_and_reset_fail_safely_while_cli_holds_lock() {
        let dir = unique_temp_dir("lock-safe");
        let db_path = dir.join(DB_FILE);
        initialize(&db_path).expect("init");
        {
            let conn = open(&db_path).expect("open");
            conn.execute(
                "INSERT INTO notes (note_type, source, title, body_md, created_at)
                 VALUES ('manual', 'test', 'Keep', 'live bytes', datetime('now'))",
                [],
            )
            .unwrap();
        }
        let snap = create_backup(&db_path, None).expect("snapshot");
        let snap_path = PathBuf::from(&snap.path);
        let live_before = fs::read(&db_path).expect("read live");

        // Simulates a running CLI session holding byte 0 of vantage.lock.
        let held = acquire_lock(&dir).expect("hold exclusive lock");
        let restore_error = restore_backup(&db_path, &snap_path).expect_err("restore must fail");
        assert!(
            restore_error.contains("busy") || restore_error.contains("locked"),
            "{restore_error}"
        );
        assert_eq!(
            fs::read(&db_path).unwrap(),
            live_before,
            "restore must not touch live db"
        );

        let reset_error = reset_database(&db_path).expect_err("reset must fail");
        assert!(
            reset_error.contains("busy") || reset_error.contains("locked"),
            "{reset_error}"
        );
        assert_eq!(
            fs::read(&db_path).unwrap(),
            live_before,
            "reset must not touch live db"
        );
        drop(held);

        let conn = open(&db_path).expect("open after lock release");
        let title: String = conn
            .query_row("SELECT title FROM notes LIMIT 1", [], |row| row.get(0))
            .unwrap();
        assert_eq!(title, "Keep");
    }

    /// A database written by v8, before money moved to integer minor units.
    fn pre009_fixture(path: &Path) {
        let conn = Connection::open(path).expect("pre-0009 open");
        conn.execute_batch(HISTORY_DDL).expect("history table");
        for migration in MIGRATIONS.iter().filter(|m| m.version < 9) {
            conn.execute_batch(migration.sql)
                .unwrap_or_else(|e| panic!("apply {}: {e}", migration.name));
            conn.execute(
                "INSERT INTO schema_migrations (version, name, applied_at)
                 VALUES (?1, ?2, datetime('now'))",
                params![migration.version, migration.name],
            )
            .expect("record migration");
        }
        conn.execute_batch(
            "             INSERT INTO platforms (id, status) VALUES ('p1', 'active');
             INSERT INTO work_sessions (platform_id, started_at, duration_mins, focus_mode)
                 VALUES ('p1', '2026-01-01 00:00:00', 16, 0);
             INSERT INTO payouts (platform_id, paid_at, amount_usd, settled_inr) VALUES
                 ('p1', '2026-01-01 00:00:00', 0.1, 0.1),
                 ('p1', '2026-01-02 00:00:00', 0.2, 0.2),
                 ('p1', '2026-01-03 00:00:00', 19.99, 19.99),
                 ('p1', '2026-01-04 00:00:00', 1234.56, 1234.56),
                 ('p1', '2026-01-05 00:00:00', 0.0, 0.0),
                 ('p1', '2026-01-06 00:00:00', 0.01, NULL);
             UPDATE user_preferences SET monthly_earnings_target = 19.99 WHERE id = 1;
             INSERT INTO workspace_sites
                 (id, name, url, category, role, created_at, target_rate)
                 VALUES ('site', 'Site', 'https://example.com', 'dev', 'work',
                         '2026-01-01 00:00:00', 1234.56);",
        )
        .expect("legacy money data");
    }

    fn no_foreign_key_violations(conn: &Connection) {
        let mut stmt = conn.prepare("PRAGMA foreign_key_check").unwrap();
        let mut rows = stmt.query([]).unwrap();
        assert!(
            rows.next().unwrap().is_none(),
            "foreign_key_check must be empty"
        );
    }

    #[test]
    fn money_migration_converts_legacy_real_amounts_exact() {
        let dir = unique_temp_dir("money-migration");
        let path = dir.join(DB_FILE);
        pre009_fixture(&path);
        let conn = open(&path).expect("open pre-0009 database");
        assert_eq!(schema_version(&conn).unwrap(), 8);

        assert_eq!(
            migrate(&conn).expect("migrate to minor units"),
            latest_version()
        );
        assert_eq!(schema_version(&conn).unwrap(), latest_version());

        let amounts: Vec<Option<i64>> = conn
            .prepare("SELECT amount_usd_cents FROM payouts ORDER BY id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            amounts,
            vec![
                Some(10),
                Some(20),
                Some(1999),
                Some(123456),
                Some(0),
                Some(1)
            ]
        );
        let settled: Vec<Option<i64>> = conn
            .prepare("SELECT settled_inr_paise FROM payouts ORDER BY id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            settled,
            vec![Some(10), Some(20), Some(1999), Some(123456), Some(0), None],
            "0.1/0.2/19.99/1234.56/0.0 convert exactly and NULL stays NULL"
        );
        let types: Vec<String> = conn
            .prepare("SELECT typeof(amount_usd_cents) FROM payouts ORDER BY id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert!(
            types.iter().all(|kind| kind == "integer"),
            "all USD amounts must be stored as INTEGER: {types:?}"
        );
        let null_type: String = conn
            .query_row(
                "SELECT typeof(settled_inr_paise) FROM payouts WHERE settled_inr_paise IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(null_type, "null");

        let monthly: i64 = conn
            .query_row(
                "SELECT monthly_earnings_target_minor FROM user_preferences WHERE id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(monthly, 1999);
        let rate: i64 = conn
            .query_row(
                "SELECT target_rate_minor FROM workspace_sites WHERE id = 'site'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(rate, 123456);
        let has_old_column = has_column(&conn, "payouts", "amount_usd").unwrap();
        assert!(!has_old_column, "legacy REAL column must be gone");

        let indexes: Vec<String> = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'index' AND name IN
                 ('idx_payouts_platform', 'idx_payouts_paid', 'idx_workspace_sites_role')",
            )
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            indexes.len(),
            3,
            "money rebuild must restore its indexes: {indexes:?}"
        );
        let view_rate: (i64, i64, i64) = conn
            .query_row(
                "SELECT total_usd_cents, usd_cents_per_hr, unbilled_mins
                 FROM platform_rates WHERE platform_id = 'p1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(view_rate.0, 125486);
        assert_eq!(
            view_rate.1, 470573,
            "view uses half-up integer rate math under SQLite integer division"
        );
        assert_eq!(
            view_rate.2, 0,
            "a payout dated after every session leaves nothing unbilled"
        );

        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |row| row.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
        no_foreign_key_violations(&conn);
    }

    #[test]
    fn restore_upgrades_pre_0009_backup_safely() {
        let dir = unique_temp_dir("restore-money");
        let backup_path = dir.join("pre-0009-backup.db");
        pre009_fixture(&backup_path);
        {
            let backup_conn = open(&backup_path).expect("open pre-0009 backup");
            assert_eq!(schema_version(&backup_conn).unwrap(), 8);
        }

        let db_path = dir.join(DB_FILE);
        initialize(&db_path).expect("initialize live database");
        let report = restore_backup(&db_path, &backup_path).expect("restore pre-0009 backup");
        assert_eq!(report.schema_version, latest_version());
        let safety = PathBuf::from(report.safety_backup.expect("safety backup created"));
        assert!(safety.is_file(), "pre-restore safety backup must exist");

        let conn = open(&db_path).expect("open restored database");
        assert_eq!(schema_version(&conn).unwrap(), latest_version());
        let total: i64 = conn
            .query_row("SELECT SUM(amount_usd_cents) FROM payouts", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(total, 10 + 20 + 1999 + 123456 + 1);
        let settled: Vec<Option<i64>> = conn
            .prepare("SELECT settled_inr_paise FROM payouts ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            settled,
            vec![Some(10), Some(20), Some(1999), Some(123456), Some(0), None]
        );
        let integrity: String = conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
        no_foreign_key_violations(&conn);
    }
}
