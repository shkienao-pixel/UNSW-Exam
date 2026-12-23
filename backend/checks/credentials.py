"""Run local key rotations. Only randomly generated placeholder strings are used."""

from __future__ import annotations

import secrets

import httpx
from psycopg import Connection

from .scenarios import concurrently, expect
from .services import ADMIN


def exercise_keys(origin: str, db: Connection) -> None:
    from app.core.supabase_client import get_supabase
    from app.services.llm_key_service import get_api_key

    route = "/admin/api-keys"
    with httpx.Client(
        base_url=origin, headers={"X-Admin-Secret": ADMIN}, trust_env=False, timeout=16
    ) as client:

        def add():
            placeholder = secrets.token_urlsafe(30)
            body = {"api_key": placeholder, "provider": "gemini", "label": "Check"}
            response = client.post(route, json=body)
            assert placeholder not in response.text and "enc:" not in response.text
            return expect(response, 201)["id"], placeholder

        saved = dict(concurrently(add))
        rows = expect(client.get(route))
        active = [record for record in rows if record["is_active"]]
        assert len(saved) == len(rows) == 5 and len(active) == 1
        assert all("api_key" not in record for record in rows)
        assert db.execute(
            "SELECT count(*) FROM api_keys WHERE api_key LIKE 'enc:%'"
        ).fetchone() == (5,)
        store = get_supabase()
        assert get_api_key("gemini", store) == saved[active[0]["id"]]
        target = next(key for key in saved if key != active[0]["id"])
        selected = expect(client.patch(f"{route}/{target}/activate"))
        assert selected["activated_id"] == target and get_api_key("gemini", store) == saved[target]
        assert expect(client.delete(f"{route}/{target}"))["deleted_id"] == target
        assert get_api_key("gemini", store) is None
        assert client.patch(f"{route}/{target}/activate").status_code == 404
    print(
        "PASS · simultaneous provider changes, encrypted storage, cache refresh and deletion",
        flush=True,
    )
