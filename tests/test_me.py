import argparse
import os
import sqlite3
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest import mock

import me


def data_env(root: Path, legacy: Path | None = None):
    """Points both clients at temporary folders instead of the real profile."""
    return mock.patch.dict(
        os.environ,
        {
            "VANTAGE_DATA_DIR": str(root / "Vantage"),
            "VANTAGE_LEGACY_DATA_DIR": str(legacy if legacy is not None else root / "me"),
        },
    )


def legacy_fixture(path: Path, with_blocker: bool = True) -> None:
    """A database written by an older release: no migration history at all."""
    path.parent.mkdir(parents=True, exist_ok=True)
    files = me.migration_files()
    conn = sqlite3.connect(str(path))
    try:
        conn.executescript(files[0][2].read_text(encoding="utf-8"))
        if with_blocker:
            conn.executescript(files[1][2].read_text(encoding="utf-8"))
            conn.executescript(files[2][2].read_text(encoding="utf-8"))
            conn.executescript(
                "DROP TABLE IF EXISTS weekly_schedule; DROP TABLE IF EXISTS app_meta;"
            )
        conn.executescript(
            """
            INSERT INTO work_sessions (platform_id, started_at, duration_mins, focus_mode, notes)
                VALUES ('outlier', '2026-01-02 09:00:00', 90, 0, 'legacy session');
            INSERT INTO payouts (platform_id, paid_at, amount_usd, settled_inr)
                VALUES ('outlier', '2026-01-03 10:00:00', 25.5, 2100.0);
            INSERT INTO pipeline_logs (log_date, metric, count) VALUES ('2026-01-02', 'applications', 4);
            UPDATE daily_targets SET target = 9 WHERE metric = 'applications';
            INSERT INTO notes (note_type, source, platform_id, title, body_md, created_at)
                VALUES ('manual', 'cli', 'outlier', 'Legacy rubric', 'keep the handshake todo',
                        '2026-01-02 09:30:00');
            """
        )
        conn.commit()
    finally:
        conn.close()


def tables(conn: sqlite3.Connection) -> set[str]:
    return {
        row[0]
        for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
        )
    }


class CliDataValidationTests(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        me.init_db(self.conn)

    def tearDown(self):
        self.conn.close()

    def test_paid_rejects_invalid_usd_without_mutation(self):
        for amount in (0, -1, float("nan"), float("inf"), float("-inf")):
            with self.subTest(amount=amount):
                with self.assertRaises(SystemExit):
                    me.cmd_paid(
                        self.conn,
                        argparse.Namespace(platform="test-payout", usd=amount, inr=None),
                    )
                self.assertIsNone(
                    self.conn.execute(
                        "SELECT id FROM platforms WHERE id = 'test-payout'"
                    ).fetchone()
                )
                self.assertEqual(
                    self.conn.execute("SELECT COUNT(*) FROM payouts").fetchone()[0], 0
                )

    def test_paid_rejects_invalid_inr_without_mutation(self):
        for amount in (-1, float("nan"), float("inf"), float("-inf")):
            with self.subTest(amount=amount):
                with self.assertRaises(SystemExit):
                    me.cmd_paid(
                        self.conn,
                        argparse.Namespace(platform="test-payout", usd=1, inr=amount),
                    )
                self.assertIsNone(
                    self.conn.execute(
                        "SELECT id FROM platforms WHERE id = 'test-payout'"
                    ).fetchone()
                )
                self.assertEqual(
                    self.conn.execute("SELECT COUNT(*) FROM payouts").fetchone()[0], 0
                )

    def test_hit_decrement_never_makes_counter_negative(self):
        me.cmd_hit(self.conn, argparse.Namespace(metric="app", count=-5))
        count = self.conn.execute(
            "SELECT count FROM pipeline_logs WHERE metric = 'applications'"
        ).fetchone()[0]
        self.assertEqual(count, 0)

    def test_target_rejects_negative_value_without_update(self):
        with self.assertRaises(SystemExit):
            me.cmd_target(self.conn, argparse.Namespace(metric="app", target=-1))
        target = self.conn.execute(
            "SELECT target FROM daily_targets WHERE metric = 'applications'"
        ).fetchone()[0]
        self.assertEqual(target, 15)


class MigrationTests(unittest.TestCase):
    def test_in_memory_schema_is_versioned_and_idempotent(self):
        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        try:
            me.init_db(conn)
            self.assertEqual(me.schema_version(conn), me.latest_schema_version())
            me.init_db(conn)
            recorded = conn.execute("SELECT COUNT(*) FROM schema_migrations").fetchone()[0]
            self.assertEqual(recorded, me.latest_schema_version())
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM platforms").fetchone()[0], 0)
        finally:
            conn.close()

    def test_empty_history_table_is_baselined(self):
        with tempfile.TemporaryDirectory() as tmp:
            conn = sqlite3.connect(str(Path(tmp) / "vantage.db"))
            try:
                files = me.migration_files()
                conn.executescript(files[0][2].read_text(encoding="utf-8"))
                conn.executescript(files[1][2].read_text(encoding="utf-8"))
                conn.executescript(me.SCHEMA_MIGRATIONS_DDL)
                conn.executescript(
                    "INSERT INTO notes (note_type, source, title, body_md, created_at)"
                    " VALUES ('manual', 'test', 'Kept', 'body', '2026-01-01 00:00:00');"
                )
                conn.commit()
                self.assertEqual(me.migrate(conn), me.latest_schema_version())
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0], 1)
                self.assertEqual(
                    conn.execute("SELECT COUNT(*) FROM weekly_schedule").fetchone()[0], 7
                )
            finally:
                conn.close()

    def test_migration_files_are_ordered_and_named(self):
        files = me.migration_files()
        self.assertTrue(files, "shared SQL migrations must exist")
        versions = [version for version, _, _ in files]
        self.assertEqual(versions, sorted(versions))
        self.assertEqual(len(versions), len(set(versions)))
        self.assertEqual(me.latest_schema_version(), versions[-1])

    def test_failed_migration_is_rolled_back(self):
        conn = sqlite3.connect(":memory:")
        try:
            me.init_db(conn)
            conn.execute("DELETE FROM schema_migrations WHERE version = ?", (me.latest_schema_version(),))
            conn.commit()
            with tempfile.TemporaryDirectory() as tmp:
                broken = Path(tmp) / "0099_broken.sql"
                broken.write_text("THIS IS NOT SQL;", encoding="utf-8")
                with mock.patch.object(
                    me, "migration_files", return_value=[(99, "0099_broken", broken)]
                ):
                    with self.assertRaises(me.SchemaError):
                        me.migrate(conn)
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM schema_migrations").fetchone()[0],
                me.latest_schema_version() - 1,
            )
        finally:
            conn.close()


class StoragePathTests(unittest.TestCase):
    def test_paths_match_the_desktop_app(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with data_env(root):
                self.assertEqual(me.db_path(), root / "Vantage" / "vantage.db")
                self.assertEqual(me.config_path(), root / "Vantage" / "config.json")
                self.assertEqual(me.legacy_db_path(), root / "me" / "me.db")
                self.assertTrue(
                    (root / "Vantage").is_dir(), "the data folder is created on demand"
                )

    def test_paths_survive_spaces_and_non_ascii(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "Some User" / "Vantäge data"
            with data_env(root):
                conn = me.get_db()
                try:
                    self.assertTrue(me.db_path().is_file())
                    self.assertTrue(str(me.db_path()).endswith("vantage.db"))
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM platforms").fetchone()[0], 0
                    )
                finally:
                    conn.close()


class FreshInstallTests(unittest.TestCase):
    def test_first_run_creates_schema_defaults_and_config(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with data_env(root):
                conn = me.get_db()
                try:
                    self.assertTrue(me.db_path().is_file())
                    self.assertTrue(me.config_path().is_file())
                    self.assertEqual(me.schema_version(conn), me.latest_schema_version())
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM platforms").fetchone()[0], 0
                    )
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM daily_targets").fetchone()[0], 3
                    )
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM weekly_schedule").fetchone()[0], 7
                    )
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM work_sessions").fetchone()[0], 0)
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM payouts").fetchone()[0], 0)
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0], 0)
                    out = StringIO()
                    with redirect_stdout(out):
                        me.cmd_status(conn, argparse.Namespace())
                        me.cmd_hit(conn, argparse.Namespace(metric="app", count=1))
                        me.write_note(conn, "manual", "test", "Probe", "searchable payload")
                    self.assertIn("PLATFORM BOARD", out.getvalue())
                finally:
                    conn.close()

                # Reopening must not duplicate default records or reset anything.
                conn = me.get_db()
                try:
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM platforms").fetchone()[0], 0
                    )
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM schema_migrations").fetchone()[0],
                        me.latest_schema_version(),
                    )
                    hits = conn.execute(
                        "SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH 'searchable'"
                    ).fetchone()[0]
                    self.assertEqual(hits, 1)
                finally:
                    conn.close()

    def test_schema_exposes_everything_the_desktop_needs(self):
        with tempfile.TemporaryDirectory() as tmp:
            with data_env(Path(tmp)):
                conn = me.get_db()
                try:
                    self.assertTrue(
                        {
                            "platforms",
                            "work_sessions",
                            "payouts",
                            "pipeline_logs",
                            "daily_targets",
                            "notes",
                            "notes_fts",
                            "weekly_schedule",
                            "schema_migrations",
                            "app_meta",
                        }
                        <= tables(conn)
                    )
                    views = {
                        row[0]
                        for row in conn.execute(
                            "SELECT name FROM sqlite_master WHERE type = 'view'"
                        )
                    }
                    self.assertIn("platform_rates", views)
                    columns = {row[1] for row in conn.execute("PRAGMA table_info(platforms)")}
                    self.assertIn("blocker", columns)
                    week = {
                        row[1] for row in conn.execute("PRAGMA table_info(weekly_schedule)")
                    }
                    self.assertTrue(
                        {
                            "day_idx",
                            "day_name",
                            "category",
                            "block_mins",
                            "share_pct",
                            "focus_plan",
                            "suggested_platforms",
                            "app_target",
                            "proposal_target",
                        }
                        <= week
                    )
                    # The exact columns the Rust dashboard selects.
                    rows = conn.execute(
                        "SELECT platform_id, status, last_checked_at, next_action, total_mins,"
                        " total_usd, total_inr, usd_per_hr, inr_per_hr, unbilled_mins"
                        " FROM platform_rates"
                    ).fetchall()
                    self.assertEqual(len(rows), 0)
                finally:
                    conn.close()


class LegacyMigrationTests(unittest.TestCase):
    def test_existing_database_and_config_are_migrated(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "me" / "me.db"
            legacy_fixture(source)
            (root / "me" / "config.json").write_text('{"model_path":"D:\\\\models\\\\m.gguf"}', encoding="utf-8")
            source_bytes = source.read_bytes()

            with data_env(root):
                status = me.migrate_legacy_data()
                self.assertEqual(status["status"], "migrated", status)
                self.assertTrue(Path(status["backup"]).is_file(), "a source backup is written")

                conn = me.get_db()
                try:
                    self.assertEqual(me.schema_version(conn), me.latest_schema_version())
                    self.assertEqual(
                        conn.execute(
                            "SELECT target FROM daily_targets WHERE metric = 'applications'"
                        ).fetchone()[0],
                        9,
                    )
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM work_sessions").fetchone()[0], 1
                    )
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM payouts").fetchone()[0], 1)
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM weekly_schedule").fetchone()[0], 7
                    )
                    hits = conn.execute(
                        "SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH 'handshake'"
                    ).fetchone()[0]
                    self.assertEqual(hits, 1, "the migrated FTS index must stay searchable")
                finally:
                    conn.close()

                self.assertEqual(
                    me.config_path().read_text(encoding="utf-8"),
                    '{"model_path":"D:\\\\models\\\\m.gguf"}',
                )
                self.assertEqual(source.read_bytes(), source_bytes, "the source is untouched")

                conn = sqlite3.connect(str(source))
                try:
                    self.assertNotIn("schema_migrations", tables(conn))
                finally:
                    conn.close()

    def test_migration_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            legacy_fixture(root / "me" / "me.db")
            with data_env(root):
                first = me.migrate_legacy_data()
                self.assertEqual(first["status"], "migrated")
                backups = sorted((root / "me").glob("me.db.backup-*"))
                self.assertEqual(len(backups), 1)

                second = me.migrate_legacy_data()
                self.assertEqual(second["status"], "already_imported")
                self.assertEqual(len(sorted((root / "me").glob("me.db.backup-*"))), 1)

                conn = me.get_db()
                try:
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0], 1)
                finally:
                    conn.close()

    def test_legacy_database_without_blocker_column_is_upgraded(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            legacy_fixture(root / "me" / "me.db", with_blocker=False)
            with data_env(root):
                status = me.migrate_legacy_data()
                self.assertEqual(status["status"], "migrated", status)
                conn = me.get_db()
                try:
                    self.assertEqual(me.schema_version(conn), me.latest_schema_version())
                    columns = {row[1] for row in conn.execute("PRAGMA table_info(platforms)")}
                    self.assertIn("blocker", columns)
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0], 1)
                finally:
                    conn.close()

    def test_conflict_preserves_both_databases(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with data_env(root):
                conn = me.get_db()
                conn.close()
                destination_bytes = me.db_path().read_bytes()
                legacy_fixture(root / "me" / "me.db")
                source_bytes = (root / "me" / "me.db").read_bytes()

                status = me.migrate_legacy_data()
                self.assertEqual(status["status"], "conflict")
                self.assertIn("untouched", status["message"])
                self.assertEqual(me.db_path().read_bytes(), destination_bytes)
                self.assertEqual((root / "me" / "me.db").read_bytes(), source_bytes)

    def test_corrupt_legacy_database_is_preserved(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "me").mkdir(parents=True)
            source = root / "me" / "me.db"
            source.write_bytes(b"this is definitely not sqlite")
            with data_env(root):
                status = me.migrate_legacy_data()
                self.assertEqual(status["status"], "failed")
                self.assertIn("left untouched", status["message"])
                self.assertFalse(me.db_path().exists(), "no half-written database is left")
                self.assertEqual(source.read_bytes(), b"this is definitely not sqlite")

    def test_unrecognised_legacy_database_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "me").mkdir(parents=True)
            source = root / "me" / "me.db"
            conn = sqlite3.connect(str(source))
            try:
                conn.execute("CREATE TABLE somebody_elses (id INTEGER PRIMARY KEY)")
                conn.commit()
            finally:
                conn.close()
            with data_env(root):
                status = me.migrate_legacy_data()
                self.assertEqual(status["status"], "failed")
                self.assertIn("does not look like a Vantage database", status["message"])

    def test_failed_copy_leaves_original_and_backup(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            legacy_fixture(root / "me" / "me.db")
            source_bytes = (root / "me" / "me.db").read_bytes()
            with data_env(root), mock.patch.object(
                me, "_import_database", side_effect=sqlite3.OperationalError("disk full")
            ):
                status = me.migrate_legacy_data()
            self.assertEqual(status["status"], "failed")
            self.assertFalse((root / "Vantage" / "vantage.db").exists())
            self.assertEqual((root / "me" / "me.db").read_bytes(), source_bytes)
            self.assertEqual(len(sorted((root / "me").glob("me.db.backup-*"))), 1)

    def test_existing_destination_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with data_env(root):
                conn = me.get_db()
                conn.execute(
                    "INSERT INTO notes (note_type, source, title, body_md, created_at)"
                    " VALUES ('manual', 'test', 'Destination note', 'keep me', '2026-01-01 00:00:00')"
                )
                conn.commit()
                conn.close()
            legacy_fixture(root / "me" / "me.db")
            with data_env(root):
                status = me.migrate_legacy_data()
                self.assertEqual(status["status"], "conflict")
                conn = me.get_db()
                try:
                    titles = [
                        row[0] for row in conn.execute("SELECT title FROM notes").fetchall()
                    ]
                    self.assertEqual(titles, ["Destination note"])
                finally:
                    conn.close()


class AiIndependenceTests(unittest.TestCase):
    def test_core_commands_work_without_llama_server(self):
        with tempfile.TemporaryDirectory() as tmp:
            with data_env(Path(tmp)):
                conn = me.get_db()
                out = StringIO()
                try:
                    with redirect_stdout(out):
                        me.cmd_status(conn, argparse.Namespace())
                        me.cmd_done(
                            conn, argparse.Namespace(platform="outlier", mins=15, note="no ai")
                        )
                        me.cmd_paid(
                            conn, argparse.Namespace(platform="outlier", usd=5.0, inr=None)
                        )
                        me.cmd_target(conn, argparse.Namespace(metric="reply", target=4))
                        me.cmd_note(
                            conn,
                            argparse.Namespace(text="offline note", platform=None, title=None),
                        )
                        me.cmd_notes(conn, argparse.Namespace(action="today", query=[]))
                    text = out.getvalue()
                    self.assertIn("PLATFORM BOARD", text)
                    self.assertIn("PIPELINE TODAY", text)
                    self.assertEqual(
                        conn.execute("SELECT COUNT(*) FROM work_sessions").fetchone()[0], 1
                    )
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM payouts").fetchone()[0], 1)
                finally:
                    conn.close()

    def test_review_without_a_server_explains_and_changes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            with data_env(Path(tmp)):
                conn = me.get_db()
                out = StringIO()
                try:
                    with mock.patch.object(me, "is_llama_healthy", return_value=False), redirect_stdout(out):
                        me.cmd_review(conn, argparse.Namespace())
                    self.assertIn("llama-server is not running", out.getvalue())
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0], 0)
                finally:
                    conn.close()

    def test_unreachable_server_is_handled(self):
        with tempfile.TemporaryDirectory() as tmp:
            with data_env(Path(tmp)):
                config = me.load_config()
                config["llama_url"] = "http://127.0.0.1:9/v1/chat/completions"
                config["llama_health_url"] = "http://127.0.0.1:9/health"
                conn = me.get_db()
                out = StringIO()
                try:
                    with mock.patch.object(me, "load_config", return_value=config), redirect_stdout(out):
                        me.cmd_review(conn, argparse.Namespace())
                    self.assertIn("llama-server is not running", out.getvalue())
                finally:
                    conn.close()


class CorruptDestinationTests(unittest.TestCase):
    def test_corrupt_destination_database_raises_clear_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            with data_env(Path(tmp)):
                me.app_dir()
                me.db_path().write_bytes(b"not sqlite at all")
                with self.assertRaises(me.SchemaError) as caught:
                    me.get_db()
                self.assertIn("Vantage", str(caught.exception))
                self.assertEqual(me.db_path().read_bytes(), b"not sqlite at all")


class Phase2DataReliabilityTests(unittest.TestCase):
    def test_backup_validate_export_prefs_and_todos_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with data_env(root):
                conn = me.get_db()
                try:
                    out = StringIO()
                    with redirect_stdout(out):
                        me.cmd_validate(conn, argparse.Namespace())
                        me.cmd_prefs(conn, argparse.Namespace(currency="INR", timezone="Asia/Kolkata"))
                        me.cmd_todos(
                            conn,
                            argparse.Namespace(action="add", priority="high", rest=["Ship", "release"]),
                        )
                        backup_file = root / "manual-backup.db"
                        me.cmd_backup(conn, argparse.Namespace(out=str(backup_file)))
                        json_file = root / "export.json"
                        me.cmd_export(conn, argparse.Namespace(format="json", out=str(json_file)))
                        csv_dir = root / "csv_out"
                        me.cmd_export(conn, argparse.Namespace(format="csv", out=str(csv_dir)))
                    text = out.getvalue()
                    self.assertIn("OK: integrity=ok", text)
                    self.assertIn("currency=INR timezone=Asia/Kolkata", text)
                    self.assertTrue(backup_file.is_file())
                    self.assertTrue(json_file.is_file())
                    self.assertTrue((csv_dir / "todos.csv").is_file())
                    self.assertIn("Ship release", (csv_dir / "todos.csv").read_text(encoding="utf-8"))
                finally:
                    conn.close()

    def test_csv_export_guards_spreadsheet_formulas(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with data_env(root):
                conn = me.get_db()
                try:
                    me.cmd_todos(
                        conn,
                        argparse.Namespace(
                            action="add", priority="high", rest=["=cmd|'/C calc'!A0"]
                        ),
                    )
                    me.write_note(
                        conn, "manual", "test", "=1+1", '=HYPERLINK("http://example.com")'
                    )
                    csv_dir = root / "csv_guard"
                    me.cmd_export(conn, argparse.Namespace(format="csv", out=str(csv_dir)))
                finally:
                    conn.close()
            todos = (csv_dir / "todos.csv").read_text(encoding="utf-8")
            notes = (csv_dir / "notes.csv").read_text(encoding="utf-8")
            self.assertIn("'=cmd|", todos)
            self.assertIn("'=1+1", notes)
            self.assertIn("\"'=HYPERLINK(", notes)
            self.assertNotIn(",=HYPERLINK(", notes)


if __name__ == "__main__":
    unittest.main()
