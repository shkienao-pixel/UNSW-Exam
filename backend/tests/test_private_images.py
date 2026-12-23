"""Reserve durable identifiers for assets and grant temporary access at read time."""

from unittest.mock import MagicMock, patch

import pytest
from storage3.exceptions import StorageApiError

from app.core.exceptions import AppError, NotFoundError
from app.services import image_storage, notes_service
from app.services.exams import grading, images, pages

NAME = "a" * 32 + ".png"
PATH = f"answers/owner/{NAME}"
CROP = f"questions/7/{'b' * 32}.jpg"
BASE = "https://test.supabase.co/storage/v1/object/sign/exam-study-images/"
PNG = b"\x89PNG\r\n\x1a\n"


def test_private_bucket_must_be_confirmed_before_any_bytes_are_sent():
    db = MagicMock()
    db.storage.get_bucket.return_value.public = True
    with pytest.raises(AppError) as error:
        notes_service.upload_block_image(db, "owner", PNG, "image/png")
    assert error.value.status_code == 503
    db.storage.create_bucket.assert_not_called()
    db.storage.from_.assert_not_called()
    db.storage.get_bucket.side_effect = StorageApiError("no", "Forbidden", 403)
    with pytest.raises(AppError):
        image_storage.store(db, "answers", "owner", PNG, "image/png")
    db.storage.create_bucket.assert_not_called()


def test_initial_signing_failure_cleans_up_only_the_new_object():
    db = MagicMock()
    db.storage.get_bucket.return_value.public = False
    store = db.storage.from_.return_value
    store.create_signed_url.side_effect = TimeoutError()
    with pytest.raises(AppError):
        image_storage.upload_image(db, "notes", "owner", PNG, "image/png")
    store.remove.assert_called_once_with([store.upload.call_args.args[0]])


@pytest.mark.parametrize(
    "path",
    [
        f"notes/owner/{NAME}",
        f"answers/owner/sub/{NAME}",
        f"answers/other/{NAME}",
        f"answers/owner/../{NAME}",
        CROP,
        "answers/owner/test.png",
        "answers/owner/" + "a" * 32 + ".svg",
    ],
)
def test_attachments_cannot_cross_owners_or_namespaces(path):
    with pytest.raises(AppError) as problem:
        images.stable_answer("[IMG:" + BASE + path + "?token=prior]\nAnswer", "owner")
    assert problem.value.status_code == 422


def test_answer_is_signed_for_the_grader_and_canonical_in_both_receipt_and_attempt():
    db = MagicMock()
    store = db.storage.from_.return_value
    store.create_signed_url.return_value = {"signedURL": BASE + PATH + "?token=new"}
    student = "[IMG:" + BASE + PATH + "?token=old]\nSolution"
    answers = [{"question_id": 4, "user_answer": student}]
    captured = []

    def mark(results, batch, key):
        captured.extend(batch)
        results[0].update(is_correct=True, feedback="OK")

    with (
        patch.object(
            grading, "_load_questions", return_value={4: {"question_type": "short_answer"}}
        ),
        patch.object(grading.receipts, "claim", return_value={"claim_id": "one"}) as claim,
        patch.object(grading, "_get_openai_key", return_value="test"),
        patch.object(grading, "_grade_short_answers_batch", side_effect=mark),
        patch.object(grading.credit_service, "receipt", return_value={"ok": True}) as finish,
    ):
        from uuid import uuid4

        grading.grade_answers(db, "owner", "course", answers, uuid4())
    assert captured[0][2] == student.replace("token=old", "token=new")
    expected = student.replace("?token=old", "")
    assert claim.call_args.args[4][0]["user_answer"] == expected
    assert finish.call_args.args[2]["p_attempts"][0]["user_answer"] == expected
    assert answers[0]["user_answer"] == student
    store.create_signed_url.assert_called_once_with(PATH, expires_in=3600)


def test_mistake_and_favorites_sign_only_their_authorised_fields():
    db = MagicMock()
    store = db.storage.from_.return_value
    store.create_signed_urls.return_value = [
        {"path": p, "signedURL": BASE + p + "?token=now"} for p in [PATH, CROP]
    ]
    rows = [
        {"page_image_url": BASE + CROP, "user_answer": "[IMG:" + BASE + PATH + "]\nLine"},
        {"user_answer": "[IMG:" + BASE + PATH.replace("owner", "another") + "]\nText"},
        {"page_image_url": "https://other.invalid/image.png"},
    ]
    result = images.display_images(db, rows, "owner")
    assert result[0]["user_answer"].endswith("?token=now]\nLine")
    assert result[0]["page_image_url"] == BASE + CROP + "?token=now"
    assert result[1]["user_answer"] == "Text"
    assert result[2] == rows[2]
    store.create_signed_urls.assert_called_once_with([CROP, PATH], expires_in=3600)


def test_question_key_must_be_the_current_crop_for_that_question_and_paper():
    db = MagicMock()
    row = {"source_type": "past_exam", "artifact_id": 7, "page_image_url": BASE + CROP}
    db.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [
        row
    ]
    unlocks = db.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value
    unlocks.data = []
    for scope, name in [("7", NAME), ("9", CROP.split("/")[-1]), ("7", CROP.split("/")[-1])]:
        with pytest.raises(NotFoundError):
            images.question_link(db, "owner", 1, scope, name)
    db.storage.from_.assert_not_called()
    unlocks.data = [{"artifact_id": 7}]
    db.storage.from_.return_value.create_signed_url.return_value = {"signedURL": "safe"}
    assert images.question_link(db, "owner", 1, "7", CROP.split("/")[-1]) == "safe"


def test_nested_notebook_images_refresh_without_changing_public_links_or_the_original_blocks():
    db = MagicMock()
    stable = BASE + "notes/owner/" + NAME
    blocks = [
        {
            "children": [
                {"props": {"url": stable + "?token=old"}},
                {"props": {"url": "https://example.test/learn"}},
            ]
        }
    ]
    safe = notes_service._images(db, "owner", blocks, reading=False)
    assert safe[0]["children"][0]["props"]["url"] == stable
    assert blocks[0]["children"][0]["props"]["url"].endswith("?token=old")
    db.storage.from_.return_value.create_signed_url.return_value = {
        "signedURL": stable + "?token=fresh"
    }
    updated = notes_service._images(db, "owner", safe, reading=True)
    assert updated[0]["children"][0]["props"]["url"] == stable + "?token=fresh"
    assert updated[0]["children"][1] == blocks[0]["children"][1]


def test_reextracting_a_paper_preserves_crops_still_referenced_by_another_question():
    db = MagicMock()
    private = MagicMock()
    legacy = MagicMock()
    db.storage.from_.side_effect = {image_storage.BUCKET: private, "exam-pages": legacy}.__getitem__
    db.table.return_value.select.return_value.like.return_value.limit.return_value.execute.return_value.data = [
        {"page_image_url": BASE + CROP}
    ]
    private.list.return_value = [
        {"name": CROP.split("/")[-1]},
        {"name": NAME},
        {"name": "keep.txt"},
    ]
    legacy.list.return_value = [{"name": "p1_q2.jpg"}, {"name": "other.jpg"}]
    pages.purge_artifact_page_images(db, 7)
    private.remove.assert_called_once_with(["questions/7/" + NAME])
    legacy.remove.assert_called_once_with(["7/p1_q2.jpg"])
    db.storage.create_bucket.assert_not_called()
