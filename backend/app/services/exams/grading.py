"""Grade a whole submission and commit all attempts together with its debit."""

from uuid import UUID, uuid4

from supabase import Client

from app.core.exceptions import AppError, InsufficientCreditsError
from app.services import credit_service, image_storage
from app.services.bilingual import choice_feedback
from app.services.generate_service import _get_openai_key

from . import receipts
from .images import stable_answer
from .marking import _grade_short_answers_batch, _parse_image_answer
from .questions import _normalize_past_exam_question


def _load_questions(db: Client, user_id: str, course_id: str, ids: list[int]) -> dict[int, dict]:
    rows = (
        db.table("exam_questions")
        .select(
            "id, course_id, artifact_id, source_type, question_type, question_text, options, correct_answer"
        )
        .eq("course_id", course_id)
        .in_("id", ids)
        .execute()
        .data
        or []
    )
    by_id = {row["id"]: _normalize_past_exam_question(row) for row in rows}
    if set(ids) != by_id.keys():
        raise AppError("有题目不属于这门课程或已被删除。", 404)
    papers = {q["artifact_id"] for q in rows if q["source_type"] == "past_exam"}
    if papers:
        unlocked = (
            db.table("exam_unlocks")
            .select("artifact_id")
            .eq("user_id", user_id)
            .in_("artifact_id", list(papers))
            .execute()
            .data
            or []
        )
        if not papers.issubset({item["artifact_id"] for item in unlocked}):
            raise AppError("请先解锁试卷。", 403)
    return by_id


def _mark(db: Client, user_id: str, answers: list[dict], questions: dict[int, dict]) -> list[dict]:
    results = []
    batch = []
    for index, answer in enumerate(answers):
        qid = answer["question_id"]
        q = questions[qid]
        text = answer["user_answer"].strip()
        url, _ = _parse_image_answer(text)
        if url and (path := image_storage.object_path(url, "answers", user_id)):
            text = text.replace(url, image_storage.link(db, path), 1)
        key = (q.get("correct_answer") or "").strip().upper()
        if q["question_type"] == "mcq" and key in ("A", "B", "C", "D") and not url:
            correct = key == text.upper()
            feedback = choice_feedback(key, correct)
            results.append({"question_id": qid, "is_correct": correct, "feedback": feedback})
        else:
            results.append({"question_id": qid, "is_correct": None, "feedback": None})
            batch.append((index, q, text))
    if batch:
        try:
            _grade_short_answers_batch(results, batch, _get_openai_key(db))
        except Exception as exc:
            raise AppError("批改未完成，未扣积分，请重试。", 502) from exc
        if any(
            type(r.get("is_correct")) is not bool or not isinstance(r.get("feedback"), str)
            for r in results
        ):
            raise AppError("批改结果不完整，未扣积分，请重试。", 502)
    return results


def grade_answers(
    db: Client, user_id: str, course_id: str, answers: list[dict], request_id: UUID | None = None
) -> list[dict]:
    ids = [a["question_id"] for a in answers]
    if not ids or len(ids) != len(set(ids)) or any(not a["user_answer"].strip() for a in answers):
        raise AppError("请提交已作答的题目，每题仅提交一次。", 422)
    answers = [{**a, "user_answer": stable_answer(a["user_answer"], user_id)} for a in answers]
    cost = credit_service.COSTS["exam_submit"]
    claim_id = None
    if request_id is None:
        # Older clients do not supply a key. Keep their existing one-shot behavior.
        balance = credit_service.get_balance(db, user_id)
        if balance < cost:
            raise InsufficientCreditsError(balance, cost)
    questions = _load_questions(db, user_id, course_id, ids)
    if request_id is not None:
        reservation = receipts.claim(db, user_id, course_id, request_id, answers, cost)
        if reservation.get("results"):
            return reservation["results"]
        claim_id = reservation["claim_id"]

    try:
        results = _mark(db, user_id, answers, questions)
        attempts = [
            {**r, "user_answer": a["user_answer"]} for a, r in zip(answers, results, strict=True)
        ]
        params = {
            "p_user_id": user_id,
            "p_course_id": course_id,
            "p_submission_id": str(request_id or uuid4()),
            "p_cost": cost,
            "p_attempts": attempts,
        }
        if claim_id:
            params["p_claim_id"] = claim_id
        operation = "finish_exam_submission" if claim_id else "save_exam_attempts"
        receipt = credit_service.receipt(db, operation, params)
        if not receipt["ok"]:
            raise AppError("试卷或题目已变化，请刷新后重试。", 409)
        return receipt.get("results") or results
    except Exception:
        if claim_id and request_id:
            receipts.release(db, user_id, request_id, claim_id)
        raise
