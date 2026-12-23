"""Exam normalization, real PDF rasterization and model-free grading checks."""

import base64
import json
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

from app.core.exceptions import AppError, InsufficientCreditsError
from app.services import credit_service
from app.services.exams import grading, images, mock, questions, vision
from app.services.study_models import StudyModel

MCQ = {
    "id": 3,
    "question_type": "mcq",
    "question_text": "Choose",
    "source_type": "mock",
    "options": ["one", "two", "three", "four"],
    "correct_answer": "C",
    "artifact_id": None,
}
PAPER = {**MCQ, "id": 4, "source_type": "past_exam", "artifact_id": 9}
SHORT = {
    **MCQ,
    "id": 5,
    "question_type": "short_answer",
    "question_text": "Explain",
    "correct_answer": "why",
    "options": None,
}
ANSWER = {"question_id": 3, "user_answer": "c"}


def test_inline_options_and_cross_page_continuations_keep_visual_refs():
    row = questions._normalize_past_exam_question(
        {
            "question_type": "short_answer",
            "question_text": "Which of the following is a color?\nA. Red\nB. One\nC. East\nD. Noon",
        }
    )
    assert row["question_type"] == "mcq" and row["options"] == ["Red", "One", "East", "Noon"]
    first = {"question_text": "start", "continues_to_next": True, "question_index": 1}
    rest = {
        **MCQ,
        "question_text": "end",
        "continues_from_prev": True,
        "page_image_url": "crop",
        "has_visual": True,
    }
    merged = questions._merge_cross_page_questions([first, rest, {"question_text": "next"}])
    assert [(q["question_index"], q["question_text"]) for q in merged] == [
        (1, "start\nend"),
        (2, "next"),
    ]
    assert merged[0]["page_image_url"] == "crop" and merged[0]["correct_answer"] == "C"
    assert first["question_text"] == "start"


@pytest.mark.parametrize(
    ("start", "end", "cropped"),
    [(20, 40, True), ("invalid", 75, False), (95, 20, False), (None, None, False)],
)
def test_real_pdf_is_cropped_or_kept_readable_when_coordinates_are_unusable(start, end, cropped):
    import pymupdf

    with pymupdf.open() as doc:
        page = doc.new_page(width=200, height=300)
        page.insert_text((20, 30), "Question 1")
        page.draw_rect((25, 65, 160, 105), color=(0, 0, 0), fill=(0.1, 0.4, 0.7))
        pdf = doc.tobytes()
    with (
        patch("openai.OpenAI") as provider,
        patch.object(vision, "_upload_page_image", return_value="url") as upload,
    ):
        item = {**MCQ, "visual_y_start_pct": start, "visual_y_end_pct": end, "has_visual": True}
        chat = provider.return_value.chat.completions.create
        chat.return_value.choices[0].message.content = json.dumps(
            {"page_has_visual": True, "questions": [item]}
        )
        rows = vision._extract_questions_vision(pdf, StudyModel("openai", "test"), MagicMock(), 1)
        assert len(rows) == 1 and rows[0]["page_image_url"] == "url"
        image = pymupdf.Pixmap(upload.call_args.args[1])
        assert image.width == 300 and image.height == (120 if cropped else 450)


@pytest.mark.parametrize(
    ("rows", "total", "want"),
    [([MCQ], 6, (6, 0)), ([SHORT], 4, (0, 4)), ([MCQ, MCQ, SHORT], 15, (10, 5))],
)
def test_mock_paper_mix_preserves_real_course_distribution(rows, total, want):
    assert mock.paper_mix(rows, total) == want


def test_malformed_answers_never_create_ungradable_mock_questions():
    rows = mock._normalize_mock_questions(
        [
            None,
            {**MCQ, "correct_answer": "Z"},
            {**MCQ, "options": ["", "a", "b", "c"]},
            {**SHORT, "correct_answer": None},
            SHORT,
            MCQ,
        ],
        1,
        1,
    )
    assert [(q["question_type"], q["question_index"]) for q in rows] == [
        ("mcq", 1),
        ("short_answer", 2),
    ]


@pytest.fixture
def attempt():
    db = MagicMock()
    with (
        patch.object(credit_service, "get_balance", return_value=60) as balance,
        patch.object(credit_service, "receipt", return_value={"ok": True}) as receipt,
    ):
        yield db, balance, receipt


def test_single_choice_submission_is_local_and_settles_once(attempt):
    db, _, receipt = attempt
    with (
        patch.object(grading, "_load_questions", return_value={3: MCQ}),
        patch.object(grading, "study_model") as key,
    ):
        rows = grading.grade_answers(db, "u", "c", [ANSWER])
        assert rows == [
            {
                "question_id": 3,
                "is_correct": True,
                "feedback": "【English】\nCorrect.\n\n【中文】\n回答正确！",
            }
        ]
        key.assert_not_called()
        receipt.assert_called_once()
        assert receipt.call_args.args[1] == "save_exam_attempts"
        params = receipt.call_args.args[2]
        assert params["p_cost"] == 50 and params["p_attempts"] == [{**rows[0], "user_answer": "c"}]


@pytest.mark.parametrize("answers", [[], [ANSWER, ANSWER], [{**ANSWER, "user_answer": " "}]])
def test_blank_or_duplicate_answers_cannot_charge(attempt, answers):
    db, balance, receipt = attempt
    with pytest.raises(AppError):
        grading.grade_answers(db, "u", "c", answers)
    balance.assert_not_called()
    receipt.assert_not_called()


def test_unpaid_and_locked_questions_stop_before_the_model(attempt):
    db, balance, receipt = attempt
    questions_read = db.table.return_value.select.return_value.eq.return_value.in_.return_value.execute.return_value
    questions_read.data = []
    with pytest.raises(AppError) as missing:
        grading.grade_answers(db, "u", "c", [ANSWER])
    assert missing.value.status_code == 404
    questions_read.data = [PAPER]
    db.table.return_value.select.return_value.eq.return_value.in_.return_value.execute.side_effect = [
        MagicMock(data=[PAPER]),
        MagicMock(data=[]),
    ]
    with pytest.raises(AppError) as denied:
        grading.grade_answers(db, "u", "c", [{"question_id": 4, "user_answer": "A"}])
    assert denied.value.status_code == 403
    balance.return_value = 0
    with pytest.raises(InsufficientCreditsError):
        grading.grade_answers(db, "u", "c", [ANSWER])
    receipt.assert_not_called()


def test_failed_written_marking_never_creates_partial_attempts(attempt):
    db, _, receipt = attempt
    with (
        patch.object(grading, "_load_questions", return_value={3: MCQ, 5: SHORT}),
        patch.object(grading, "study_model", return_value="mock"),
        patch.object(grading, "_grade_short_answers_batch"),
    ):
        with pytest.raises(AppError) as failure:
            grading.grade_answers(
                db, "u", "c", [ANSWER, {"question_id": 5, "user_answer": "Reason"}]
            )
        assert failure.value.status_code == 502
        receipt.assert_not_called()


def test_answer_attachment_validates_mime_size_and_owner():
    db = MagicMock()
    for encoded in (
        "!!bad!!",
        base64.b64encode(b"not an image").decode(),
        "A" * (14 * 1024 * 1024),
    ):
        with pytest.raises(AppError):
            images.upload_answer(db, "u", encoded, "image/png")
    db.storage.from_.assert_not_called()
    good = "https://test.supabase.co/storage/v1/object/public/answer-images/u/abc.png"
    with patch.object(
        images, "get_settings", return_value=MagicMock(supabase_url="https://test.supabase.co")
    ):
        images.verify_image_owner(good, "u")
        for bad in [
            good.replace("test.", "other."),
            good.replace("/u/", "/other/"),
            good.replace("abc", "../x/abc"),
        ]:
            with pytest.raises(AppError):
                images.verify_image_owner(bad, "u")


@pytest.mark.parametrize("label", ["(C)", "C. cyan", "cyan", "c", "C"])
def test_labeled_or_verbatim_answers_are_comparable_to_choice_letters(label):
    text = "Choose one.\n(A) red\n(B) blue\n(C) cyan\n(D) black"
    row = questions._normalize_past_exam_question(
        {"question_text": text, "question_type": "short_answer", "correct_answer": label}
    )
    assert row["question_type"] == "mcq" and row["question_text"] == "Choose one."
    assert row["correct_answer"] == "C" and row["options"] == ["red", "blue", "cyan", "black"]


def test_retry_gets_original_grade_without_new_model_call_or_balance_check(attempt):
    db, balance, receipt = attempt
    request_id = uuid4()
    marks = [{"question_id": 3, "feedback": "earlier", "is_correct": True}]
    receipt.return_value = {"ok": True, "results": marks}
    with (
        patch.object(grading, "_load_questions", return_value={3: MCQ}),
        patch.object(grading, "_mark") as mark,
    ):
        assert grading.grade_answers(db, "u", "c", [ANSWER], request_id) == marks
    balance.assert_not_called()
    mark.assert_not_called()
    receipt.assert_called_once()
    assert receipt.call_args.args[1] == "claim_exam_submission"
    assert receipt.call_args.args[2]["p_request_id"] == str(request_id)


def test_one_lease_follows_a_submission_until_grade_and_charge_are_saved(attempt):
    db, _, receipt = attempt
    request_id = uuid4()
    claim = str(uuid4())
    grades = [{"question_id": 3, "is_correct": True, "feedback": "ok"}]
    receipt.side_effect = [{"ok": True, "claim_id": claim}, {"ok": True, "results": grades}]
    with patch.object(grading, "_load_questions", return_value={3: MCQ}):
        assert grading.grade_answers(db, "u", "c", [ANSWER], request_id) == grades
    assert receipt.call_count == 2
    assert receipt.call_args.args[1] == "finish_exam_submission"
    params = receipt.call_args.args[2]
    assert params["p_submission_id"] == str(request_id) and params["p_claim_id"] == claim
    assert params["p_cost"] == 50


@pytest.mark.parametrize("code", ["pending", "conflict"])
def test_pending_or_conflicting_receipts_never_grade_or_release_another_worker(attempt, code):
    db, _, receipt = attempt
    receipt.return_value = {"ok": False, "code": code}
    with (
        patch.object(grading, "_load_questions", return_value={3: MCQ}),
        patch.object(grading, "_mark") as mark,
        patch.object(grading.receipts, "release") as release,
        pytest.raises(AppError) as exc,
    ):
        grading.grade_answers(db, "u", "c", [ANSWER], uuid4())
    assert exc.value.status_code == 409
    mark.assert_not_called()
    release.assert_not_called()


def test_lost_result_releases_only_the_unfinished_claim(attempt):
    db, _, receipt = attempt
    request_id = uuid4()
    receipt.side_effect = [{"ok": True, "claim_id": "own-claim"}, AppError("timeout", 503)]
    with patch.object(grading, "_load_questions", return_value={3: MCQ}), pytest.raises(AppError):
        grading.grade_answers(db, "u", "c", [ANSWER], request_id)
    query = db.table.return_value.delete.return_value
    query.eq.assert_called_with("user_id", "u")
    query.eq.return_value.eq.assert_called_with("request_id", str(request_id))
    query.eq.return_value.eq.return_value.eq.assert_called_with("claim_id", "own-claim")
    query.eq.return_value.eq.return_value.eq.return_value.is_.assert_called_with("results", "null")


def test_grade_receipt_only_reads_the_original_owner_and_course():
    db = MagicMock()
    key = uuid4()
    query = db.table.return_value.select.return_value
    result = query.eq.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value
    result.data = [{"lease_until": "2001-03-10T00:00:00Z", "results": None}]
    lookup = grading.receipts.lookup
    assert lookup(db, "me", "math", key) == {"status": "expired"}
    query.eq.assert_called_with("user_id", "me")
    query.eq.return_value.eq.assert_called_with("course_id", "math")
    query.eq.return_value.eq.return_value.eq.assert_called_with("request_id", str(key))
    result.data = [{"lease_until": "2099-03-10T00:00:00Z", "results": None}]
    assert lookup(db, "me", "math", key) == {"status": "pending"}
    result.data = [{"results": [{"is_correct": False}]}]
    assert lookup(db, "me", "math", key)["status"] == "done"
    result.data = []
    with pytest.raises(AppError) as exc:
        lookup(db, "other", "math", key)
    assert exc.value.status_code == 404
