"""Run with python -m checks.integration [--browser] in this directory."""

from __future__ import annotations

import argparse
import json
import os
import secrets
import subprocess
import sys
from unittest.mock import patch

from .accounts import exercise_checkout, exercise_recovery, exercise_removal, exercise_signup
from .credentials import exercise_keys
from .database import COURSE, ROOT, SECOND, STUDENT, USERS, database, migrate
from .media import exercise_images
from .proxy import exercise_proxy
from .scenarios import exercise_api, exercise_jobs, seed
from .services import ADMIN, PASSWORD, application, gateway, postgrest, serve
from .upgrade import exercise_upgrade


def local_traffic(event, args):
    if event == "socket.connect":
        address = args[1]
        if not isinstance(address, tuple):
            return
        host = address[0]
    elif event == "socket.getaddrinfo":
        host = args[0]
    else:
        return
    if host not in ("127.0.0.1", "::1", "localhost"):
        raise RuntimeError("Integration checks may only access loopback")


def browser_check(db, marker):
    script = ROOT / "frontend/preview/integration.mjs"
    data = {
        "email": USERS[STUDENT],
        "password": PASSWORD,
        "admin": ADMIN,
        "course": COURSE,
        "marker": marker,
    }
    env = {
        k: os.environ[k]
        for k in ("PATH", "HOME", "TMPDIR", "PLAYWRIGHT_BROWSERS_PATH", "LANG")
        if k in os.environ
    }
    translated = {
        "Edges": "边缘",
        "Sobel": "索贝尔算子",
        "Sobel estimates the spatial gradient.": "索贝尔算子估计空间梯度。",
    }

    def offline_translation(system, payload, *_, **__):
        assert "Translate each string" in system and "Simplified Chinese" in system
        return json.dumps([translated[text] for text in json.loads(payload)], ensure_ascii=False)

    # Only the model boundary is stubbed. Auth, storage, old mono-language cards, receipts
    # and the translation response shape run through the same stack as the app.
    with (
        patch("app.services.generate_service._get_openai_key", return_value="offline-fixture"),
        patch("app.services.generate_service._chat", side_effect=offline_translation) as translator,
    ):
        subprocess.run(
            ["node", str(script)],
            input=json.dumps(data),
            env=env,
            text=True,
            timeout=105,
            check=True,
        )
        translated_inputs = [
            text for call in translator.call_args_list for text in json.loads(call.args[1])
        ]
        assert sorted(translated_inputs) == sorted(translated)
        print(
            "PASS · browser historical answer pairs, options and feedback without duplicate charges",
            flush=True,
        )

    def rows(sql):
        return db.execute(sql, [STUDENT]).fetchall()

    assert rows("SELECT amount FROM credit_transactions WHERE user_id=%s ORDER BY amount") == [
        (-150,),
        (-100,),
        (-50,),
        (1,),
    ]
    assert rows("SELECT balance FROM user_credits WHERE user_id=%s") == [(1501,)]
    assert rows("SELECT card_index,card_back FROM flashcard_mistakes WHERE user_id=%s") == [
        (0, "Edges")
    ]
    assert rows("SELECT done FROM planner_progress WHERE user_id=%s") == [(False,)]
    assert rows("SELECT is_correct FROM exam_attempts WHERE user_id=%s") == [(False,)]
    notes = rows("SELECT page,content FROM block_notes WHERE user_id=%s ORDER BY page")
    assert (
        len(notes) == 2 and "Sobel 计算梯度" in str(notes[0][1]) and "Week two" in str(notes[1][1])
    )
    assert rows("SELECT status FROM user_feedback WHERE user_id=%s") == [("adopted",)]
    assert db.execute("SELECT max_uses FROM invites WHERE max_uses=3").fetchall() == [(3,)]
    assert db.execute("SELECT name FROM courses WHERE code='COMP9024'").fetchone() == (
        "Data Structures and Algorithms · 数据结构与算法",
    )
    assert db.execute("SELECT balance FROM user_credits WHERE user_id=%s", [SECOND]).fetchone() == (
        1300,
    )
    print(
        "PASS · persisted exam, flashcard, notebook, balance and individual ledger entries",
        flush=True,
    )


def run(browser: bool = False, nginx: bool = False):
    if not __debug__:
        raise RuntimeError("Run these checks with Python assertions enabled")
    for name in ("http_proxy", "https_proxy", "all_proxy"):
        os.environ.pop(name, None)
        os.environ.pop(name.upper(), None)
    sys.addaudithook(local_traffic)
    exercise_upgrade()
    with database() as (db, work):
        migrate(db)
        seed(db)
        with postgrest(work) as origin, serve(provider := gateway(origin, db)) as service:
            api = application(service, work)
            marker = secrets.token_urlsafe(24)
            if browser:

                @api.get("/_local_release_check")
                def identify():
                    return {"id": marker}

            with serve(api, 8005 if browser else 0) as address:
                exercise_api(address)
                exercise_jobs(address)
                exercise_signup(address, db)
                if browser:
                    browser_check(db, marker)
                exercise_images(address, db)
                exercise_checkout(address, db)
                exercise_keys(address, db)
                exercise_removal(address, db)
                exercise_recovery(address, provider.state.mail)
                if nginx:
                    exercise_proxy(address, work, db)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Also verify the local Next.js production build on port 3210",
    )
    parser.add_argument(
        "--nginx",
        action="store_true",
        help="Exercise a local Nginx and TLS proxy with a 50 MiB upload",
    )
    flags = parser.parse_args()
    run(flags.browser, flags.nginx)
