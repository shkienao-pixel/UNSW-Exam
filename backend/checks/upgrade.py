"""Rehearse a populated 037 upgrade in a separate, disposable PostgreSQL instance."""

from pathlib import Path

from psycopg import Connection, sql

from .database import (
    COURSE,
    NEW_USER,
    STUDENT,
    apply_files,
    database,
    migration_files,
    prepare_schema,
    verify_schema,
)

# 041/044 add two empty fields, 049 extends the MIME list, 052 reconciles active providers.
# Check those changes separately and compare every other legacy value, including timestamps.
EXCEPTIONS = {
    ("public", "generation_jobs"): ["request_id", "claim_id"],
    ("public", "api_keys"): ["is_active", "updated_at"],
    ("storage", "buckets"): ["allowed_mime_types"],
}


def snapshot(db: Connection, tables: list[tuple[str, str]]) -> dict:
    saved = {}
    for table in tables:
        query = sql.SQL("SELECT to_jsonb(t) - %s::text[] FROM {} t ORDER BY 1").format(
            sql.Identifier(*table)
        )
        saved[table] = db.execute(query, [EXCEPTIONS.get(table, [])]).fetchall()
    return saved


def exercise_entitlements(db: Connection):
    def value(query, *params):
        return db.execute(query, params).fetchone()[0]

    material = value("SELECT id FROM artifacts WHERE file_hash='legacy-proof'")
    with db.transaction():
        db.execute("SET LOCAL ROLE service_role")
        assert value("SELECT activate_registration(%s)", STUDENT)["existing"]
        assert value("SELECT activate_registration(%s)", NEW_USER)["code"] == "unverified"
        assert (
            value("SELECT enroll_with_credits(%s,%s,'T2',2026,4,100)", STUDENT, COURSE)["code"]
            == "enrolled"
        )
        for kind, cost in [("summary", 300), ("past_exam", 150)]:
            assert value(
                "SELECT unlock_study_content(%s,%s,%s,%s,%s)", STUDENT, COURSE, kind, cost, material
            )["already_unlocked"]
        assert value("SELECT unlock_study_files(%s,%s,50,%s)", STUDENT, COURSE, material)[
            "already_unlocked"
        ]
        assert (
            value("SELECT settle_credit_order(NULL,'legacy-paid',%s,990,'aud',NULL)", STUDENT)[
                "credits_granted"
            ]
            == 0
        )
        assert value("SELECT balance FROM user_credits WHERE user_id=%s", STUDENT) == 900
        assert value("SELECT count(*) FROM credit_transactions") == 2
        assert value("SELECT count(*) FROM exam_attempts WHERE mistake_status='mastered'") == 1
        assert value("SELECT count(*) FROM user_notes") == 1


def exercise_upgrade():
    with database() as (db, _):
        files = migration_files()
        prepare_schema(db)
        apply_files(db, [p for p in files if p.name < "038"])
        db.execute(Path(__file__).with_name("legacy.sql").read_text())
        tables = db.execute("""
            SELECT schemaname,tablename FROM pg_tables
            WHERE schemaname IN ('public','auth','storage') ORDER BY 1,2
        """).fetchall()
        before = snapshot(db, tables)
        update = [p for p in files if p.name >= "038"]
        for attempt in range(2):
            apply_files(db, update)
            verify_schema(db)
            current = db.execute("SELECT activated_at FROM registration_cutover").fetchall()
            assert len(current) == 1
            if attempt == 0:
                cutover = current
            else:
                assert cutover == current
            assert db.execute("SELECT api_key FROM api_keys WHERE is_active").fetchall() == [
                ("fixture-current",)
            ]
            assert db.execute("SELECT request_id,claim_id FROM generation_jobs").fetchall() == [
                (None, None)
            ]
            types = db.execute(
                "SELECT allowed_mime_types FROM storage.buckets WHERE id='artifacts'"
            ).fetchone()[0]
            assert "application/pdf" in types and types.count("application/x-ipynb+json") == 1
            exercise_entitlements(db)
            after = snapshot(db, tables)
            for name, rows in before.items():
                assert after[name] == rows, f"Unexpected change to {name} on pass {attempt + 1}"
        print(
            f"PASS · populated 037 upgrade and repeat, {sum(map(bool, before.values()))} nonempty "
            f"legacy tables, {sum(map(len, before.values()))} rows, old rights and ledger preserved",
            flush=True,
        )
