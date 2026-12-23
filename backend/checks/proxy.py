"""Proxy the actual upload handler through a private instance of the release Nginx configuration."""

from __future__ import annotations

import os
import shutil
import socket
import ssl
import subprocess
import time
from pathlib import Path

import httpx
from psycopg import Connection

from .certificates import certificate
from .database import ROOT, STUDENT, process
from .scenarios import BASE, expect, login
from .services import HOST


def port():
    with socket.socket() as s:
        s.bind((HOST, 0))
        return s.getsockname()[1]


def exercise_proxy(origin: str, work: Path, db: Connection):
    # Override only listen addresses, certificate paths and private upstream.
    binary = os.environ.get("NGINX_BIN") or shutil.which("nginx")
    if not binary:
        raise SystemExit("Provide NGINX_BIN for the optional local gateway check.")
    gateway = work / "nginx"
    gateway.mkdir()
    (gateway / "logs").mkdir()
    certificate(gateway, HOST)
    backend_port = port()
    plain_port = port()
    config = (
        (ROOT / "nginx/nginx.conf")
        .read_text()
        .replace("listen 80;", f"listen {HOST}:{plain_port};")
        .replace("listen 443 ssl;", f"listen {HOST}:{backend_port} ssl;")
    )
    config = config.replace(
        "/etc/letsencrypt/live/api.exammaster.tech/", str(gateway) + "/"
    ).replace("http://backend:8002", origin)
    if any("listen " in line and f"listen {HOST}:" not in line for line in config.splitlines()):
        raise RuntimeError("Isolated checks require loopback listeners")
    (gateway / "nginx.conf").write_text(config)
    args = [binary, "-p", str(gateway) + "/", "-c", str(gateway / "nginx.conf")]
    env = {"PATH": os.environ["PATH"], "HOME": str(work)}
    subprocess.run([*args, "-t"], check=True, env=env)
    context = ssl.create_default_context(cafile=str(gateway / "fullchain.pem"))
    log = gateway / "run.log"
    with (
        process([*args, "-g", "daemon off;"], env, log) as nginx,
        httpx.Client(
            base_url=f"https://{HOST}:{backend_port}", trust_env=False, verify=context, timeout=35
        ) as client,
    ):
        for _ in range(90):
            if nginx.poll() is not None:
                raise RuntimeError(log.read_text()[-400:])
            try:
                if client.get("/health").is_success:
                    break
            except httpx.TransportError:
                pass
            time.sleep(0.04)
        else:
            raise RuntimeError("The private TLS gateway did not start")
        login(client, STUDENT)
        path = BASE + "/artifacts"
        size = 50 * 1024**2

        def upload(n):
            return client.post(
                path,
                files={"file": ("期末复习笔记.txt", b"x" * n, "text/plain")},
                data={"doc_type": "lecture"},
            )

        row = expect(upload(size), 201)
        assert row["status"] == "pending" and row["file_name"] == "期末复习笔记.txt"
        assert row["storage_url"] and row["storage_path"]
        assert db.execute(
            "SELECT storage_url FROM artifacts WHERE id=%s", [row["id"]]
        ).fetchone() == (None,)
        too_large = upload(size + 1)
        assert too_large.status_code == 413 and "50 MB" in too_large.json()["detail"]
        assert db.execute(
            "SELECT count(*) FROM artifacts WHERE file_name='期末复习笔记.txt'"
        ).fetchone() == (1,)
        print(
            "PASS · local TLS, Nginx, 50 MiB multipart upload and exact one-byte excess", flush=True
        )
