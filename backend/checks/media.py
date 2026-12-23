"""Run attachment requests through the real storage client, with a disposable in-memory bucket."""

import base64
import json
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException, Request
from psycopg import Connection

from .database import COURSE, SECOND, STUDENT

PREFIX = "/storage/v1/object/sign/exam-study-images/"
PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


def mount(api: FastAPI):
    settings = {}
    objects = set()

    @api.get("/storage/v1/bucket/exam-study-images")
    def bucket():
        if not settings:
            from fastapi.responses import JSONResponse

            return JSONResponse(
                {"statusCode": "404", "error": "NoSuchBucket", "message": "Missing"},
                status_code=400,
            )
        return {
            **settings,
            "owner": "test",
            "created_at": "2026-01-01T00:00:00Z",
            "updated_at": "2026-01-01T00:00:00Z",
        }

    @api.post("/storage/v1/bucket")
    async def create(request: Request):
        body = await request.json()
        assert body["id"] == "exam-study-images" and body["public"] is False and not settings
        settings.update(body)
        return {"name": body["id"]}

    @api.post("/storage/v1/object/exam-study-images/{path:path}")
    async def image(path: str, request: Request):
        assert settings and path not in objects and await request.body()
        objects.add(path)
        return {"Key": "exam-study-images/" + path}

    def issue(path):
        if path not in objects:
            raise HTTPException(404, "No image")
        return {"signedURL": "/object/sign/exam-study-images/" + path + "?token=" + uuid4().hex}

    @api.post("/storage/v1/object/sign/exam-study-images/{path:path}")
    async def sign(path: str, request: Request):
        assert int((await request.json())["expiresIn"]) == 3600
        return issue(path)

    @api.post("/storage/v1/object/sign/exam-study-images")
    async def sign_batch(request: Request):
        body = await request.json()
        assert int(body["expiresIn"]) == 3600
        return [{**issue(path), "error": None, "path": path} for path in reversed(body["paths"])]


def exercise_images(origin: str, db: Connection):
    from app.core.supabase_client import get_supabase
    from app.services.exams.pages import _upload_page_image

    from .scenarios import BASE, expect, login

    with (
        httpx.Client(base_url=origin, trust_env=False) as author,
        httpx.Client(base_url=origin, trust_env=False) as peer,
    ):
        login(author, SECOND)
        login(peer, STUDENT)
        note = expect(
            author.post("/notes/block/upload", files={"image": ("fig.png", PIXEL, "image/png")})
        )["url"]
        assert PREFIX + "notes/" + SECOND + "/" in note and "?token=" in note
        ref = note.split("?", 1)[0]
        path = "/media/" + ref.split(PREFIX)[1] + "/link"
        assert peer.get(path).status_code == 404
        again = author.get(path)
        assert again.headers["cache-control"] == "private, no-store"
        assert expect(again)["url"].startswith(ref + "?token=") and expect(again)["url"] != note
        payload = {
            "content": [{"type": "image", "props": {"url": note}}],
            "course_id": COURSE,
            "page": 3,
        }
        assert peer.put("/notes/block", json=payload).status_code == 422
        expect(author.put("/notes/block", json=payload))
        raw = db.execute(
            "SELECT content FROM block_notes WHERE user_id=%s AND page=3", [SECOND]
        ).fetchone()[0]
        assert "token" not in json.dumps(raw) and raw[0]["props"]["url"] == ref
        loaded = expect(author.get("/notes/block?course_id=" + COURSE + "&page=3"))["content"][0][
            "props"
        ]["url"]
        assert loaded != note and loaded.startswith(ref + "?token=")

        answer = expect(
            author.post(
                BASE + "/exam/answer-image",
                json={"data": base64.b64encode(PIXEL).decode(), "mime_type": "image/png"},
            )
        )["url"]
        assert PREFIX + "answers/" + SECOND + "/" in answer
        crop = _upload_page_image(get_supabase(), b"\xff\xd8\xfftest", 2, 0)
        assert crop and PREFIX + "questions/2/" in crop and "?token=" not in crop
        db.execute("UPDATE exam_questions SET page_image_url=%s WHERE id=1", [crop])
        db.execute(
            "UPDATE exam_attempts SET user_answer=%s WHERE user_id=%s AND question_id=1",
            ["[IMG:" + answer.split("?", 1)[0] + "]\nProof", SECOND],
        )
        row = expect(author.get(BASE + "/exam/questions?artifact_id=2"))["questions"][0]
        assert row["page_image_url"].startswith(crop + "?token=")
        assert row["prev_answer"].startswith("[IMG:" + answer.split("?", 1)[0] + "?token=")
        renewal = "/media/" + crop.split(PREFIX)[1] + "/link?question_id="
        assert expect(author.get(renewal + "1"))["url"].startswith(crop + "?token=")
        assert author.get(renewal + "900").status_code == 404
        without = expect(peer.post("/auth/guest-token"))
        peer.headers["Authorization"] = "Bearer " + without["access_token"]
        assert peer.get(renewal + "1").status_code == 404
        assert peer.get(path).status_code == 404
    print(
        "PASS · private bucket, note isolation, token-free document, linked answer and authorised crop refresh",
        flush=True,
    )
