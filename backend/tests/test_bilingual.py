"""Any language of study still leads to a single, stable marking key."""

import json
from unittest.mock import MagicMock, patch

import pytest

from app.harness.types import GenerationRequest, ResolvedContext
from app.services import generate_service as service
from app.services.bilingual import pair
from app.services.classroom_service import _SYSTEM_PROMPT
from app.services.exams.grading import _mark
from app.services.exams.vision import _VISION_SYSTEM
from app.services.gemini_service import GEMINI_ANSWER_SYSTEM


@pytest.mark.parametrize("mode", ["quiz", "flashcards"])
def test_study_answer_format_round_trip(mode):
    answer = pair("The median resists outliers.", "中位数受异常值影响较小。")
    rows = [
        {
            "type": "mcq",
            "question": "Which filter?",
            "options": ["Mean", "Median", "Max", "Min"],
            "answer": "B",
            "explanation": answer,
        }
    ]
    if mode == "flashcards":
        rows.append({"type": "vocab", "front": "Median", "back": answer})
    while len(rows) < (15 if mode == "flashcards" else 3):
        rows.append({**rows[0], "question": f"Which filter in test image {len(rows)}?"})
    request = GenerationRequest("student", "vision", mode, num_questions=3)
    ctx = ResolvedContext(None, "Chapter 1", [], [])
    with (
        patch.object(service, "study_model", return_value="fixture"),
        patch.object(service, "review", side_effect=lambda *args: args[-1]),
        patch.object(service, "_chat", return_value=json.dumps(rows)) as chat,
    ):
        result = getattr(service, "draft_" + mode)(MagicMock(), request, ctx)
    assert chat.call_count == 1
    system = chat.call_args.args[0]
    assert "【English】" in system and "【中文】" in system
    content = json.loads(result.content)
    if mode == "quiz":
        content = content["questions"]
    else:
        assert content[1]["back"] == answer
    assert content[0]["options"][ord(content[0]["answer"]) - 65] == "Median"
    assert content[0]["explanation"] == answer


@pytest.mark.parametrize("system", [_SYSTEM_PROMPT, _VISION_SYSTEM, GEMINI_ANSWER_SYSTEM])
def test_other_answer_surfaces(system):
    assert "【English】" in system and "【中文】" in system


def test_mcq_keeps_exact_keys_and_supplies_bilingual_feedback_without_model():
    db = MagicMock()
    answers = [{"question_id": 1, "user_answer": "a"}, {"question_id": 2, "user_answer": "D"}]
    result = _mark(
        db, "student", answers, {q: {"question_type": "mcq", "correct_answer": "A"} for q in [1, 2]}
    )
    assert [r["is_correct"] for r in result] == [True, False]
    assert result[1]["feedback"] == pair("The correct answer is A.", "正确答案是 A。")
    db.table.assert_not_called()
