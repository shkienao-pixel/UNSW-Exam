"""Cross-layer release checks using HTTP, the real client library and disposable SQL."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import httpx
from psycopg import Connection

from .database import COURSE, SECOND, STUDENT, USERS
from .services import ADMIN, PASSWORD

BASE = "/courses/" + COURSE


def seed(db: Connection) -> None:
    db.execute(
        "INSERT INTO courses(id,code,name,exam_date) VALUES (%s,'COMP9517','计算机视觉',now()+interval '7 days')",
        [COURSE],
    )
    db.execute(
        "INSERT INTO user_credits(user_id,balance) VALUES (%s,1800),(%s,2000)", [STUDENT, SECOND]
    )
    db.execute(
        """
      INSERT INTO artifacts(course_id,file_name,file_hash,file_type,doc_type,uploaded_by,week)
      VALUES (%s,'Week 1.pdf','lecture-example','pdf','lecture',%s,1),
             (%s,'Final.pdf','paper-example','pdf','past_exam',NULL,2)
    """,
        [COURSE, STUDENT, COURSE],
    )
    db.execute(
        """UPDATE artifacts SET user_id=%s, storage_path='course/1.pdf',
          storage_url='https://example.invalid/storage/v1/object/sign/local-artifacts/old.pdf?token=previous'
          WHERE id=1""",
        [STUDENT],
    )
    db.execute("UPDATE artifacts SET storage_path='course/2.pdf' WHERE id=2")
    db.execute(
        """SELECT replace_material_chunks(%s,1,ARRAY['The Sobel filter approximates image gradients.'])""",
        [COURSE],
    )
    db.execute(
        """INSERT INTO exam_questions(course_id,artifact_id,source_type,question_type,question_text,options,correct_answer,explanation)
      VALUES(%s,2,'past_exam','mcq','Which operator detects edges?',
             '["Sobel","Quantization","Resizing","Pooling"]','A','Sobel estimates the spatial gradient.')""",
        [COURSE],
    )
    deck = [{"type": "vocab", "front": "What does a Sobel filter detect?", "back": "Edges"}]
    db.execute(
        "INSERT INTO outputs(course_id,user_id,output_type,content) VALUES (%s,%s,'flashcards',%s)",
        [COURSE, STUDENT, json.dumps(deck)],
    )
    db.execute(
        """INSERT INTO course_content(course_id,content_type,content_json,status)
        VALUES (%s,'summary','{"title":"图像滤波","sections":[{"heading":"Sobel","content":"Image gradients"}]}','published')""",
        [COURSE],
    )


def expect(response: httpx.Response, *allowed: int):
    if response.status_code not in (allowed or (200,)):
        raise AssertionError(
            f"{response.request.method} {response.request.url.path}: {response.status_code} {response.text[:130]}"
        )
    return response.json() if response.content else None


def login(c: httpx.Client, user: str):
    session = expect(c.post("/auth/login", json={"email": USERS[user], "password": PASSWORD}))
    c.headers["Authorization"] = "Bearer " + session["access_token"]
    assert expect(c.get("/auth/me"))["id"] == user


def concurrently(method, n=5):
    with ThreadPoolExecutor(max_workers=n) as pool:
        pending = [pool.submit(method) for _ in range(n)]
        return [task.result() for task in pending]


def exercise_api(origin: str):
    def client():
        return httpx.Client(base_url=origin, trust_env=False, timeout=20)

    with client() as user, client() as other, client() as guest:
        assert expect(user.get("/health"))["supabase"] == "connected"
        login(user, STUDENT)
        login(other, SECOND)
        content = {
            "knowledge_points": [
                {"id": "k1", "title": "图像梯度"},
                {"id": "k2", "title": "图像金字塔"},
            ]
        }
        plan = expect(
            user.put(
                "/admin/planner/" + COURSE,
                json={"blueprint": content},
                headers={"X-Admin-Secret": ADMIN},
            )
        )
        assert plan["blueprint"] == content
        assert (
            expect(user.get(BASE + "/planner?time_zone=Australia%2FSydney"))["stats"]["total_kp"]
            == 2
        )
        preview = expect(guest.post("/auth/guest-token"))
        guest.headers["Authorization"] = "Bearer " + preview["access_token"]
        assert expect(guest.get("/auth/me"))["is_guest"]
        assert expect(user.get("/courses"))[0]["id"] == COURSE
        assert (
            expect(user.get("/admin/courses", headers={"X-Admin-Secret": ADMIN}))[0]["id"] == COURSE
        )
        assert guest.post("/enrollments", json={"course_id": COURSE}).status_code == 403

        def balance():
            return expect(other.get("/credits/balance"))["balance"]

        results = concurrently(lambda: other.post("/enrollments", json={"course_id": COURSE}))
        assert sorted(r.status_code for r in results) == [200, 400, 400, 400, 400], [
            (r.status_code, r.text[:120]) for r in results
        ]
        assert balance() == 1900
        assert expect(other.get("/enrollments/check/" + COURSE))["enrolled"]
        print("PASS · sessions, guest permissions, duplicate enrollment", flush=True)

        files = expect(other.get(BASE + "/artifacts"))
        assert {f["file_name"] for f in files} == {"Week 1.pdf", "Final.pdf"}
        locked = next(f for f in files if f["id"] == 1)
        assert locked["is_locked"] and not locked["storage_url"]
        link = BASE + "/artifacts/1/link"
        assert other.get(link).status_code == 404 and guest.get(link).status_code == 404
        assert "/course/1.pdf?token=local" in expect(user.get(link))["storage_url"]
        admin_rows = expect(
            user.get("/admin/artifacts?status=approved", headers={"X-Admin-Secret": ADMIN})
        )
        assert len(admin_rows) == 2 and all(
            f"/course/{item['id']}.pdf?token=local" in item["storage_url"] for item in admin_rows
        ), admin_rows
        paid = [expect(r) for r in concurrently(lambda: other.post(BASE + "/artifacts/1/unlock"))]
        assert sum(not r["already_unlocked"] for r in paid) == 1 and balance() == 1850
        assert all("/course/1.pdf?token=local" in r["storage_url"] for r in paid), paid
        renewed = other.get(link)
        assert renewed.headers["cache-control"] == "private, no-store"
        assert expect(renewed)["expires_in"] == 3600 and "previous" not in renewed.text
        assert "/course/1.pdf?token=local" in expect(other.get(link))["storage_url"]
        assert guest.get(link).status_code == 404 and balance() == 1850
        print(
            "PASS · private file links require access, expire, renew without charge and replace legacy links",
            flush=True,
        )
        study = expect(other.post(BASE + "/scope-sets", json={"name": "期中"}), 200, 201)
        scope = BASE + "/scope-sets/" + str(study["id"])
        expect(other.put(scope + "/items", json={"artifact_ids": [1]}))
        assert expect(other.get(scope))["artifact_ids"] == [1]
        assert user.get(scope).status_code in (403, 404)
        subject = BASE + "/course-content/summary"
        assert expect(other.get(subject + "/status"))["status"] == "locked"
        for r in concurrently(lambda: other.post(subject + "/unlock")):
            expect(r)
        assert balance() == 1550 and expect(other.get(subject + "/status"))["status"] == "unlocked"
        print("PASS · files, groups, unlocks and one-time content charges", flush=True)

        exam = BASE + "/exam"
        assert len(expect(other.get(exam + "/past-exams"))) == 1
        paid = [expect(r) for r in concurrently(lambda: other.post(exam + "/past/2/unlock"))]
        assert sum(r["newly_unlocked"] for r in paid) == 1 and balance() == 1400
        rows = expect(other.get(exam + "/questions?artifact_id=2"))
        assert rows["total"] == 1
        request = str(uuid4())
        headers = {"Idempotency-Key": request}
        body = {"answers": [{"question_id": 1, "user_answer": "B"}]}
        submitted = expect(other.post(exam + "/submit", json=body, headers=headers))
        assert expect(other.post(exam + "/submit", json=body, headers=headers)) == submitted
        assert balance() == 1350
        status = expect(other.get(exam + "/submissions/" + request))
        assert status["results"] == submitted["results"]
        assert user.get(exam + "/submissions/" + request).status_code == 404
        assert len(expect(other.get("/exam/mistakes"))) == 1
        assert len(expect(user.get("/exam/mistakes"))) == 0
        count = BASE + "/review-count"
        assert guest.get(count).status_code == 403
        assert expect(other.get(count)) == {"active": 1}
        assert expect(user.get(count)) == {"active": 0}
        cards = BASE + "/flashcard-mistakes"
        answer = {
            "output_id": 98765,
            "card_index": 1,
            "card_type": "practice_mcq",
            "card_front": "Direction?",
            "card_back": "A. North",
        }
        mistake = expect(other.post(cards, json=answer))
        assert expect(other.post(cards, json=answer))["id"] == mistake["id"]
        assert expect(other.get(count)) == {"active": 2}
        assert expect(user.get(count)) == {"active": 0}
        expect(other.patch(cards + "/" + str(mistake["id"]), json={"mistake_status": "mastered"}))
        assert expect(other.get(count)) == {"active": 1}
        print("PASS · private review counts, practice deduplication and mastery", flush=True)
        print("PASS · paper access, lost-receipt recovery, isolated wrong answers", flush=True)

        notes = {
            "content": [{"type": "paragraph", "content": "Example"}],
            "course_id": COURSE,
            "page": 2,
        }
        expect(other.put("/notes/block", json=notes))
        path = "/notes/block?course_id=" + COURSE + "&page=2"
        assert expect(other.get(path))["content"] == notes["content"]
        assert not expect(user.get(path))["content"]
        assert guest.put("/notes/block", json=notes).status_code == 403
        print("PASS · course notebook ownership and page isolation", flush=True)


def exercise_jobs(origin: str):
    """Keep the model stubbed, including on failure. Use the real database queue and worker."""
    import asyncio
    from unittest.mock import patch

    from app.core.supabase_client import get_supabase
    from app.services import generation_worker, job_service

    with httpx.Client(base_url=origin, trust_env=False, timeout=20) as user:
        login(user, SECOND)

        def balance():
            return expect(user.get("/credits/balance"))["balance"]

        def start(path, body):
            request = str(uuid4())
            headers = {"Idempotency-Key": request}
            receipts = [
                expect(r) for r in concurrently(lambda: user.post(path, json=body, headers=headers))
            ]
            assert all(r["job_id"] == receipts[0]["job_id"] for r in receipts)
            assert (
                expect(user.get(BASE + "/job-requests/" + request))["job_id"]
                == receipts[0]["job_id"]
            )
            return receipts[0]["job_id"]

        db = get_supabase()

        def take(job_id):
            jobs = concurrently(lambda: job_service.claim_next_pending_job(db))
            assert len([j for j in jobs if j]) == 1
            job = next(j for j in jobs if j)
            assert job["id"] == job_id
            return job

        baseline = balance()
        cards = start(BASE + "/generate/flashcards", {"artifact_ids": [1]})
        assert balance() == baseline
        job = take(cards)
        reply = [
            {
                "type": "vocab",
                "front": f"Gradient term {i}",
                "back": "【English】\nGradient.\n\n【中文】\n梯度。",
            }
            for i in range(15)
        ]
        from app.services.study_models import StudyModel

        def examiner(**kwargs):
            data = json.loads(kwargs["messages"][1]["content"])
            if "problems" not in data:
                return '{"repairs":[]}'
            return json.dumps(
                {
                    "checks": [
                        {"id": p["id"], "key": "OK", "result": "Gradient."}
                        for p in data["problems"]
                    ]
                }
            )

        with (
            patch(
                "app.services.generate_service.study_model",
                return_value=StudyModel("openai", "offline"),
            ),
            patch.object(StudyModel, "complete", side_effect=examiner) as checked,
            patch("app.services.generate_service._chat", return_value=json.dumps(reply)) as mock,
        ):
            asyncio.run(generation_worker._run_job(db, job, "release-check"))
            assert mock.called and "Sobel" in mock.call_args.args[1]
            assert checked.call_count == 4
        status = expect(user.get(BASE + "/jobs/" + cards))
        assert status["status"] == "done" and status["output_id"] and "claim_id" not in status, (
            status
        )
        assert balance() == baseline - 100
        assert not job_service.fail_job(db, job, "stale result")
        print(
            "PASS · concurrent requests, worker claim, selected sources, one charge and saved output",
            flush=True,
        )

        lesson = start("/classroom/generate", {"course_id": COURSE, "artifact_ids": [1]})
        assert balance() == baseline - 400
        job = take(lesson)
        with (
            patch(
                "app.services.classroom_service.compose_lesson",
                side_effect=RuntimeError("local failure"),
            ) as failed,
            patch.object(generation_worker.logger, "error") as logged,
        ):
            asyncio.run(generation_worker._run_job(db, job, "release-check"))
            failed.assert_awaited_once()
            logged.assert_called_once()
        assert expect(user.get(BASE + "/jobs/" + lesson))["status"] == "failed"
        assert not job_service.fail_job(db, job, "replayed failure")
        assert balance() == baseline - 100
        print("PASS · classroom prepayment, failure and a single refund", flush=True)
