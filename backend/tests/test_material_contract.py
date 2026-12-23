from unittest.mock import MagicMock

from app.models.course import AdminArtifactOut, ArtifactOut
from app.services.course_files import list_all_artifacts_admin


def test_admin_list_selects_and_preserves_week_and_processing_status():
    db = MagicMock()
    query = db.table.return_value
    query.select.return_value.order.return_value = query
    query.eq.return_value = query
    query.execute.return_value.data = [
        {
            "id": 1,
            "course_id": "vision",
            "file_name": "past.pdf",
            "file_hash": "hash",
            "doc_type": "past_exam",
            "week": 7,
            "extraction_status": "done",
            "user_id": "private",
            "created_at": "2026-02-01T00:00:00Z",
        }
    ]
    [item] = list_all_artifacts_admin(db, status="approved", course_id="vision")
    cols = query.select.call_args.args[0]
    assert "week" in cols and "extraction_status" in cols
    query.eq.assert_any_call("course_id", "vision")
    query.eq.assert_any_call("status", "approved")
    admin = AdminArtifactOut.model_validate(item).model_dump()
    assert admin["week"] == 7 and admin["extraction_status"] == "done"
    assert "user_id" not in admin
    learner = ArtifactOut.model_validate(item).model_dump()
    assert "extraction_status" not in learner and learner["week"] == 7


def test_missing_review_is_not_success_and_duplicate_review_does_not_repeat_extraction():
    import pytest
    from fastapi import BackgroundTasks

    from app.core.exceptions import NotFoundError
    from app.routers.admin.materials import approve_artifact

    db, tasks = MagicMock(), BackgroundTasks()
    receipt = db.rpc.return_value.execute.return_value
    receipt.data = {"ok": False, "code": "missing"}
    with pytest.raises(NotFoundError):
        approve_artifact(42, tasks, None, db)
    assert not tasks.tasks
    for changed in [False, True]:
        receipt.data = {"ok": True, "item": {"id": 42, "status": "approved"}, "changed": changed}
        assert approve_artifact(42, tasks, None, db)["id"] == 42
        assert len(tasks.tasks) == (2 if changed else 0)
    db.rpc.assert_called_with(
        "moderate_artifact", {"p_id": 42, "p_status": "approved", "p_reason": None}
    )
    db.table.assert_not_called()
