//! Database location, schema migrations and one-time import of the legacy
//! `%LOCALAPPDATA%\me\me.db` database.
//!
//! The SQL migrations in `migrations/` are the single source of truth shared
//! with `me.py`; they are embedded here at compile time so the packaged app
//! never depends on files next to the executable.

use rusqlite::backup::Backup;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const APP_DIR_NAME: &str = "Vantage";
pub const DB_FILE: &str = "vantage.db";
pub const CONFIG_FILE: &str = "config.json";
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
pub fn migrate(conn: &Connection) -> Result<i64, String> {
    let tables = user_tables(conn).map_err(|e| e.to_string())?;

    conn.execute_batch(HISTORY_DDL).map_err(|e| e.to_string())?;

    let mut applied: HashSet<i64> = {
        let mut stmt = conn
            .prepare("SELECT version FROM schema_migrations")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, i64>(0))
            .map_err(|e| e.to_string())?;
        rows.collect::<rusqlite::Result<HashSet<i64>>>()
            .map_err(|e| e.to_string())?
    };

    // No recorded migration (a fresh file, or an interrupted first attempt)
    // means the schema has to be recognised instead of replayed blindly.
    if applied.is_empty() {
        let existing: HashSet<&String> = tables
            .iter()
            .filter(|t| *t != "schema_migrations")
            .collect();
        if !existing.is_empty() {
            let baseline = legacy_baseline(conn)?;
            record_baseline(conn, baseline)?;
            applied = (1..=baseline).collect();
        }
    }

    for migration in MIGRATIONS {
        if applied.contains(&migration.version) {
            continue;
        }
        apply_migration(conn, migration)?;
    }

    schema_version(conn).map_err(|e| e.to_string())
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

fn record_baseline(conn: &Connection, baseline: i64) -> Result<(), String> {
    conn.execute_batch("BEGIN IMMEDIATE;")
        .map_err(|e| format!("begin baseline: {e}"))?;
    let result = (|| -> rusqlite::Result<()> {
        for migration in MIGRATIONS.iter().filter(|m| m.version <= baseline) {
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
                 VALUES (?1, ?2, datetime('now'))",
                params![migration.version, migration.name],
            )?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn
            .execute_batch("COMMIT;")
            .map_err(|e| format!("commit baseline: {e}")),
        Err(error) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(format!("baseline existing database failed: {error}"))
        }
    }
}

fn apply_migration(conn: &Connection, migration: &Migration) -> Result<(), String> {
    conn.execute_batch("BEGIN IMMEDIATE;")
        .map_err(|e| format!("begin migration {}: {e}", migration.name))?;
    let result = (|| -> rusqlite::Result<()> {
        conn.execute_batch(migration.sql)?;
        conn.execute(
            "INSERT INTO schema_migrations (version, name, applied_at)
             VALUES (?1, ?2, datetime('now'))",
            params![migration.version, migration.name],
        )?;
        Ok(())
    })();
    match result {
        Ok(()) => conn
            .execute_batch("COMMIT;")
            .map_err(|e| format!("commit migration {}: {e}", migration.name)),
        Err(error) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(format!("migration {} failed: {error}", migration.name))
        }
    }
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

/// Copies `legacy_dir/me.db` to `new_dir/vantage.db` exactly once.
///
/// The destination is never overwritten, the source is never deleted, and a
/// SQLite-aware backup of the source is written next to it first.
pub fn migrate_legacy(new_dir: &Path, legacy_dir: &Path) -> LegacyReport {
    let dest = new_dir.join(DB_FILE);
    let source = legacy_dir.join(LEGACY_DB_FILE);

    if dest.exists() {
        if !source.exists() {
            return LegacyReport::new(LegacyOutcome::NotNeeded, None);
        }
        return match legacy_import_source(&dest) {
            Some(origin) if same_file(&origin, &source) => LegacyReport::new(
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
        };
    }

    if !source.exists() {
        return LegacyReport::new(LegacyOutcome::NotNeeded, None);
    }

    let mut backup: Option<PathBuf> = None;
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
        import_database(&source, &dest)
    })();

    match outcome {
        Ok(()) => LegacyReport::new(
            LegacyOutcome::Migrated,
            Some(format!(
                "Imported existing Vantage data from {} (backup kept at {}).",
                source.display(),
                backup
                    .as_ref()
                    .map(|path| path.display().to_string())
                    .unwrap_or_default()
            )),
        ),
        Err(error) => {
            // Only remove the copy this call created; the source and its backup stay.
            if dest.exists() {
                let _ = fs::remove_file(&dest);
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

fn timestamped_backup_file(dir: &Path, prefix: &str) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    let mut candidate = dir.join(format!("{prefix}-{stamp}.db"));
    let mut suffix = 1;
    while candidate.exists() {
        candidate = dir.join(format!("{prefix}-{stamp}-{suffix}.db"));
        suffix += 1;
    }
    candidate
}

/// Creates a WAL-safe online backup of `db_path`, validates the resulting file,
/// and returns its metadata.
pub fn create_backup(db_path: &Path, dest: Option<&Path>) -> Result<BackupReport, String> {
    if !db_path.is_file() {
        return Err(format!(
            "Database file does not exist: {}",
            db_path.display()
        ));
    }
    let target = match dest {
        Some(p) => p.to_path_buf(),
        None => {
            let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
            let dir = backups_dir(data_dir);
            fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
            timestamped_backup_file(&dir, "vantage-backup")
        }
    };
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }

    let src_conn = open(db_path).map_err(|e| format!("open {}: {e}", db_path.display()))?;
    let src_counts = table_counts(&src_conn)?;
    if let Err(err) = copy_database(&src_conn, &target) {
        let _ = fs::remove_file(&target);
        return Err(err);
    }
    drop(src_conn);

    // Validate the newly written backup before reporting success.
    let validation = match validate_database(&target) {
        Ok(report) if report.valid => report,
        Ok(report) => {
            let _ = fs::remove_file(&target);
            return Err(format!("Backup validation failed: {}", report.message));
        }
        Err(err) => {
            let _ = fs::remove_file(&target);
            return Err(format!("Backup validation failed: {err}"));
        }
    };

    let dst_conn = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("verify backup counts: {e}"))?;
    let dst_counts = table_counts(&dst_conn)?;
    drop(dst_conn);
    if dst_counts != src_counts {
        let _ = fs::remove_file(&target);
        return Err("Backup verification failed: row counts do not match source".into());
    }

    let size_bytes = fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
    Ok(BackupReport {
        path: target.display().to_string(),
        size_bytes,
        schema_version: validation.schema_version,
        table_counts: validation.table_counts,
    })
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

fn remove_wal_sidecars(db_path: &Path) {
    let base = db_path.to_string_lossy();
    let _ = fs::remove_file(format!("{base}-wal"));
    let _ = fs::remove_file(format!("{base}-shm"));
}

/// Safely restores `db_path` from `backup_path`:
/// 1. Validates `backup_path` (integrity + Vantage tables) before touching anything.
/// 2. Creates a pre-restore safety backup of the current database.
/// 3. Copies into a staging file, migrates to latest schema, and verifies integrity.
/// 4. Atomically swaps the staging file into `db_path` without stale WAL sidecars.
pub fn restore_backup(db_path: &Path, backup_path: &Path) -> Result<RestoreReport, String> {
    if !backup_path.is_file() {
        return Err(format!("Backup file not found: {}", backup_path.display()));
    }
    let check = validate_database(backup_path)?;
    if !check.valid {
        return Err(format!("Cannot restore invalid backup: {}", check.message));
    }

    let safety_backup = if db_path.is_file() {
        let data_dir = db_path.parent().unwrap_or_else(|| Path::new("."));
        let dir = backups_dir(data_dir);
        fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
        let safety_path = timestamped_backup_file(&dir, "pre-restore");
        let report = create_backup(db_path, Some(&safety_path))?;
        Some(report.path)
    } else {
        None
    };

    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }

    let staging = PathBuf::from(format!("{}.restore-tmp", db_path.display()));
    let _ = fs::remove_file(&staging);
    remove_wal_sidecars(&staging);

    let stage_result = (|| -> Result<ValidationReport, String> {
        let src_conn = Connection::open_with_flags(backup_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| format!("open backup {}: {e}", backup_path.display()))?;
        copy_database(&src_conn, &staging)?;
        drop(src_conn);

        let staged_conn = open(&staging).map_err(|e| format!("open staged db: {e}"))?;
        migrate(&staged_conn)?;
        let _: (i32, i32, i32) = staged_conn
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .map_err(|e| format!("checkpoint staged db: {e}"))?;
        let _: String = staged_conn
            .query_row("PRAGMA journal_mode=DELETE", [], |r| r.get(0))
            .map_err(|e| format!("finalize staged db journal: {e}"))?;
        drop(staged_conn);
        remove_wal_sidecars(&staging);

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
            remove_wal_sidecars(&staging);
            return Err(err);
        }
    };

    // Checkpoint and remove WAL sidecars on the live file before swapping.
    if db_path.is_file() {
        if let Ok(live) = Connection::open(db_path) {
            let _ = live.busy_timeout(Duration::from_millis(5000));
            let _ = live.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
    }
    let old_tmp = PathBuf::from(format!("{}.restore-old", db_path.display()));
    let _ = fs::remove_file(&old_tmp);
    remove_wal_sidecars(db_path);

    if db_path.exists() {
        if let Err(err) = fs::rename(db_path, &old_tmp) {
            let _ = fs::remove_file(&staging);
            return Err(format!("could not replace database file: {err}"));
        }
    }

    if let Err(err) = fs::rename(&staging, db_path) {
        if old_tmp.exists() {
            let _ = fs::rename(&old_tmp, db_path);
        }
        let _ = fs::remove_file(&staging);
        return Err(format!(
            "could not move restored database into place: {err}"
        ));
    }

    let _ = fs::remove_file(&old_tmp);
    remove_wal_sidecars(db_path);

    // Re-open once in WAL mode so subsequent connections see a clean WAL db.
    let live_conn = open(db_path).map_err(|e| format!("reopen restored db: {e}"))?;
    drop(live_conn);

    Ok(RestoreReport {
        restored_from: backup_path.display().to_string(),
        safety_backup,
        schema_version: verified.schema_version,
        table_counts: verified.table_counts,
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
    fn query_indexes_exist_after_migration_eight() {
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
        assert_eq!(schema_version(&conn).unwrap(), 8);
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
        assert!(has_column(&conn, "workspace_sites", "target_rate").unwrap());
        assert!(has_column(&conn, "user_preferences", "operator_pin_verifier").unwrap());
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
}
