"""Run PostgREST, a local identity fixture and the product ASGI app on loopback."""

from __future__ import annotations

import os
import secrets
import socket
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import quote

import httpx
import jwt
import uvicorn
from cryptography.fernet import Fernet
from fastapi import FastAPI, HTTPException, Request, Response
from psycopg import Connection

from .database import GUEST, NEW_USER, USERS, binary, process

HOST = "127.0.0.1"
PASSWORD = secrets.token_urlsafe(18)
ADMIN = secrets.token_urlsafe(30)
PRIVATE = secrets.token_urlsafe(48)
CHECKOUT_TEST_SECRET = secrets.token_urlsafe(36)
TEST_CODE = "55442211"


def token(role: str, user_id: str | None = None) -> str:
    claims = {"role": role, "exp": int(time.time()) + 3600}
    if user_id:
        claims.update(sub=user_id, email=USERS[user_id], aud="authenticated")
    return jwt.encode(claims, PRIVATE, algorithm="HS256")


@contextmanager
def serve(app: FastAPI, port: int = 0):
    with socket.socket() as bound:
        bound.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        bound.bind((HOST, port))
        port = bound.getsockname()[1]
        config = uvicorn.Config(
            app, host=HOST, port=port, log_level="error", access_log=False, loop="asyncio"
        )
        server = uvicorn.Server(config)
        thread = threading.Thread(target=server.run, kwargs={"sockets": [bound]}, daemon=True)
        thread.start()
        try:
            for _ in range(200):
                if server.started:
                    break
                if not thread.is_alive():
                    raise RuntimeError("ASGI service stopped unexpectedly")
                time.sleep(0.02)
            else:
                raise TimeoutError("ASGI service did not start")
            yield f"http://{HOST}:{port}"
        finally:
            server.should_exit = True
            thread.join(6)


@contextmanager
def postgrest(work: Path):
    with socket.socket() as s:
        s.bind((HOST, 0))
        port = s.getsockname()[1]
    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(work),
        "PGRST_SERVER_HOST": HOST,
        "PGRST_SERVER_PORT": str(port),
        "PGRST_DB_SCHEMAS": "public",
        "PGRST_DB_URI": "postgresql://postgres@/postgres?host="
        + quote(str(work), safe="")
        + "&port=5432",
        "PGRST_DB_ANON_ROLE": "anon",
        "PGRST_JWT_SECRET": PRIVATE,
        "PGRST_LOG_LEVEL": "warn",
    }
    if lib := os.environ.get("POSTGREST_LIB"):
        env["DYLD_LIBRARY_PATH"] = str(Path(lib).resolve())
    address = f"http://{HOST}:{port}"
    log = work / "rest.log"
    with process([binary("postgrest")], env, log) as rest:
        ready = False
        with httpx.Client(timeout=1, trust_env=False) as client:
            for _ in range(150):
                if rest.poll() is not None:
                    break
                try:
                    if client.get(
                        address + "/", headers={"Authorization": "Bearer " + token("service_role")}
                    ).is_success:
                        ready = True
                        break
                except httpx.TransportError:
                    pass
                time.sleep(0.05)
        if not ready:
            raise RuntimeError(
                "PostgREST startup: " + log.read_text()[-450:].replace(PRIVATE, "[redacted]")
            )
        yield address


def gateway(origin: str, db: Connection) -> FastAPI:
    """Simulate GoTrue sessions. Queries pass through the actual Supabase client and PostgREST."""
    api = FastAPI()
    identities = {}
    for uid, email in USERS.items():
        if uid == NEW_USER:
            continue
        identities[uid] = {
            "id": uid,
            "email": email,
            "aud": "authenticated",
            "role": "authenticated",
            "app_metadata": {"provider": "email"},
            "user_metadata": {},
            "created_at": "2026-01-01T01:00:00Z",
            "email_confirmed_at": "2026-01-01T01:00:00Z",
        }
    sessions = {}
    renewals = {}
    api.state.mail = []
    passwords = {}

    def issue(uid):
        key = token("authenticated", uid)
        sessions["Bearer " + key] = uid
        refresh = secrets.token_urlsafe(24)
        renewals[refresh] = uid
        return {
            "access_token": key,
            "refresh_token": refresh,
            "token_type": "bearer",
            "expires_in": 3600,
            "user": identities[uid],
        }

    @api.post("/auth/v1/signup")
    async def signup(req: Request):
        body = await req.json()
        if body.get("email") != USERS[NEW_USER] or NEW_USER in identities:
            raise HTTPException(400, "Invalid example identity")
        db.execute("INSERT INTO auth.users(id,email) VALUES (%s,%s)", [NEW_USER, USERS[NEW_USER]])
        identities[NEW_USER] = dict(
            identities[GUEST], id=NEW_USER, email=USERS[NEW_USER], email_confirmed_at=None
        )
        return identities[NEW_USER]

    @api.post("/auth/v1/verify")
    async def verify(req: Request):
        body = await req.json()
        if (
            body.get("email") != USERS[NEW_USER]
            or body.get("token") != TEST_CODE
            or body.get("type") != "signup"
        ):
            raise HTTPException(400, "Invalid example code")
        stamp = db.execute(
            "UPDATE auth.users SET email_confirmed_at=now() WHERE id=%s RETURNING email_confirmed_at",
            [NEW_USER],
        ).fetchone()[0]
        identities[NEW_USER]["email_confirmed_at"] = stamp.isoformat()
        return issue(NEW_USER)

    @api.post("/auth/v1/token")
    async def login(req: Request):
        body = await req.json()
        if req.query_params.get("grant_type") == "refresh_token":
            uid = renewals.pop(body.get("refresh_token"), None)
            if uid:
                return issue(uid)
            raise HTTPException(400, "Invalid example session")
        found = next(
            (
                uid
                for uid, u in identities.items()
                if u["email"] == body.get("email") and u["email_confirmed_at"]
            ),
            None,
        )
        if not found or body.get("password") != passwords.get(found, PASSWORD):
            raise HTTPException(400, "Invalid example identity")
        return issue(found)

    @api.post("/auth/v1/recover")
    async def recover(req: Request):
        address = (await req.json()).get("email")
        uid = next((uid for uid, u in identities.items() if u["email"] == address), None)
        if uid:
            claims = {
                "role": "authenticated",
                "sub": uid,
                "aud": "authenticated",
                "exp": int(time.time()) + 300,
                "amr": [{"method": "recovery", "timestamp": int(time.time())}],
            }
            key = jwt.encode(claims, PRIVATE, algorithm="HS256")
            sessions["Bearer " + key] = uid
            api.state.mail.append((req.query_params.get("redirect_to"), key))
        return {}

    @api.put("/auth/v1/user")
    async def update(req: Request):
        bearer = req.headers.get("authorization")
        uid = sessions.get(bearer)
        if not uid or not req.headers.get("apikey"):
            raise HTTPException(401, "Invalid test session")
        claims = jwt.decode(req.headers["apikey"], PRIVATE, algorithms=["HS256"])
        if claims.get("role") != "anon":
            raise HTTPException(403, "This flow must use the public Auth client")
        password = (await req.json()).get("password")
        if not password or password == passwords.get(uid, PASSWORD):
            raise HTTPException(422, "Use a new password")
        passwords[uid] = password
        sessions.pop(bearer)
        return identities[uid]

    @api.get("/auth/v1/user")
    def user(req: Request):
        uid = sessions.get(req.headers.get("authorization"))
        if not uid or uid not in identities:
            raise HTTPException(401, "No example identity")
        return identities[uid]

    @api.get("/auth/v1/admin/users")
    def users():
        return {"users": list(identities.values())}

    @api.get("/auth/v1/admin/users/{uid}")
    def profile(uid: str):
        if uid not in identities:
            raise HTTPException(404, "Already absent")
        return identities[uid]

    @api.delete("/auth/v1/admin/users/{uid}")
    def remove(uid: str):
        if uid != NEW_USER:
            raise HTTPException(403, "Only a disposable signup can be removed")
        item = profile(uid)
        db.execute("DELETE FROM auth.users WHERE id=%s", [uid])
        del identities[uid]
        return item

    @api.post("/auth/v1/logout")
    def logout(req: Request):
        sessions.pop(req.headers.get("authorization"), None)
        return Response(status_code=204)

    @api.api_route(
        "/rest/v1/{target:path}", methods=["GET", "POST", "DELETE", "PATCH", "PUT", "HEAD"]
    )
    async def rest(req: Request, target: str):
        # Fixed destination. Keep PostgREST range, projection, profile and return preferences.
        headers = {
            k: v
            for k, v in req.headers.items()
            if k not in {"host", "connection", "content-length", "accept-encoding"}
        }
        async with httpx.AsyncClient(trust_env=False, timeout=12) as proxy:
            r = await proxy.request(
                req.method,
                origin + "/" + target,
                params=req.query_params.multi_items(),
                headers=headers,
                content=await req.body(),
            )
        forward = {
            k: v
            for k, v in r.headers.items()
            if k
            in ("content-type", "content-range", "preference-applied", "range-unit", "location")
        }
        return Response(r.content, r.status_code, headers=forward)

    from .media import mount

    mount(api)

    @api.post("/storage/v1/object/local-artifacts/{path:path}")
    async def upload(path: str, request: Request):
        # Drain uploads locally. No persistent file or external storage session.
        async with request.form() as fields:
            if not fields["file"].size:
                raise HTTPException(400, "Empty test file")
        return {"Key": "local-artifacts/" + path}

    @api.post("/storage/v1/object/sign/local-artifacts/{path:path}")
    def sign(path: str):
        return {"signedURL": "/object/sign/local-artifacts/" + path + "?token=local"}

    @api.post("/storage/v1/object/sign/local-artifacts")
    async def sign_batch(request: Request):
        return [
            {**sign(path), "error": None, "path": path} for path in (await request.json())["paths"]
        ]

    return api


def application(address: str, work: Path):
    from app.core import config

    config._settings = config.Settings(
        _env_file=None,
        app_env="production",
        supabase_url=address,
        supabase_anon_key=token("anon"),
        supabase_service_role_key=token("service_role"),
        guest_email=USERS[GUEST],
        guest_password=PASSWORD,
        admin_secret=ADMIN,
        admin_secret_extra="",
        jwt_secret=PRIVATE,
        generation_worker_enabled=False,
        data_dir=str(work / "data"),
        generation_max_inflight_per_user=3,
        api_key_encryption_key=Fernet.generate_key().decode("ascii"),
        supabase_storage_bucket="local-artifacts",
        deepseek_base_url=address,
        stripe_secret_key="local-only",
        stripe_webhook_secret=CHECKOUT_TEST_SECRET,
        openai_api_key="",
        gemini_api_key="",
        deepseek_api_key="",
        current_term="T3",
        current_year=2026,
        enrollment_cost=100,
        enrollment_max_per_term=4,
        frontend_url="http://127.0.0.1:3210",
        cors_origins="http://127.0.0.1:3210",
    )
    from app.main import create_app

    return create_app(config._settings)
