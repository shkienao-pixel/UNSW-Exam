"""A disposable PostgreSQL cluster, reachable only on a private Unix socket."""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parents[2]
STUDENT = "11111111-1111-4111-8111-111111111111"
SECOND = "22222222-2222-4222-8222-222222222222"
GUEST = "33333333-3333-4333-8333-333333333333"
COURSE = "44444444-4444-4444-8444-444444444444"
NEW_USER = "55555555-5555-4555-8555-555555555555"
USERS = {
    NEW_USER: "new-user@example.com",
    STUDENT: "student@example.com",
    SECOND: "other@example.com",
    GUEST: "guest@example.com",
}


def binary(name: str) -> str:
    if name != "postgrest" and (path := os.environ.get("PG_BIN")):
        return str(Path(path).resolve() / name)
    found = shutil.which(name)
    if found:
        return found
    raise SystemExit(f"Missing {name} for isolated integration checks")


@contextmanager
def process(args: list[str], env: dict[str, str], log: Path):
    with log.open("wb") as output:
        child = subprocess.Popen(args, stdout=output, stderr=output, env=env)
        try:
            yield child
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=12)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


@contextmanager
def database() -> Iterator[tuple[psycopg.Connection, Path]]:
    # Never inherit credentials, host names, database URLs or an installed cluster.
    with tempfile.TemporaryDirectory(prefix="em-", dir="/tmp") as temp:
        work = Path(temp)
        data = work / "pg"
        env = {"PATH": os.environ["PATH"], "LC_ALL": "C", "HOME": temp}
        init = [
            binary("initdb"),
            "-D",
            str(data),
            "-U",
            "postgres",
            "-A",
            "trust",
            "--locale=C",
            "--encoding=UTF8",
            "--no-sync",
        ]
        subprocess.run(init, check=True, env=env, stdout=subprocess.DEVNULL)
        server = [
            binary("postgres"),
            "-D",
            str(data),
            "-k",
            temp,
            "-p",
            "5432",
            "-h",
            "",
            "-F",
            "-c",
            "timezone=UTC",
        ]
        with process(server, env, work / "postgres.log") as pg:
            for _ in range(180):
                if pg.poll() is not None:
                    raise RuntimeError((work / "postgres.log").read_text()[-900:])
                if (work / ".s.PGSQL.5432").exists():
                    try:
                        conn = psycopg.connect(
                            host=temp,
                            dbname="postgres",
                            user="postgres",
                            port=5432,
                            connect_timeout=2,
                            autocommit=True,
                            sslmode="disable",
                        )
                        break
                    except psycopg.OperationalError:
                        pass
                time.sleep(0.05)
            else:
                raise TimeoutError("Isolated PostgreSQL startup timed out")
            with conn:
                assert Path(conn.execute("SHOW data_directory").fetchone()[0]).samefile(data)
                assert conn.execute("SHOW listen_addresses").fetchone() == ("",)
                yield conn, work


def prepare_schema(db: psycopg.Connection):
    db.execute("""
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE SQL AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE SQL AS $$ SELECT 'authenticated'::text $$;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE storage.objects(id uuid PRIMARY KEY,bucket_id text,name text,owner uuid);
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,UPDATE,DELETE,INSERT ON TABLES TO anon,authenticated,service_role;
    """)
    for uid, email in USERS.items():
        if uid == NEW_USER:
            continue
        db.execute("INSERT INTO auth.users VALUES (%s,%s,now())", [uid, email])


def migration_files() -> list[Path]:
    return sorted((ROOT / "backend/migrations").glob("*.sql"))


def apply_files(db: psycopg.Connection, files: list[Path]):
    for file in files:
        try:
            db.execute(file.read_text())
        except psycopg.Error as exc:
            raise RuntimeError(f"Migration {file.name} failed") from exc


def verify_schema(db: psycopg.Connection):
    db.execute((ROOT / "backend/scripts/verify_schema.sql").read_text())


def migrate(db: psycopg.Connection):
    prepare_schema(db)
    files = migration_files()
    apply_files(db, files)
    verify_schema(db)
    print(f"PostgreSQL {db.info.server_version} · {len(files)} migrations applied", flush=True)
