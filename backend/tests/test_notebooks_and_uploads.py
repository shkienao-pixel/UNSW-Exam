from io import BytesIO
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db
from app.core.exceptions import AppError
from app.main import create_app
from app.services import artifact_service as files
from app.services import image_storage
from app.services import notes_service as notes


def test_notes_save_needs_server_receipt_and_valid_page():
    db = MagicMock()
    db.rpc.return_value.execute.return_value.data = None
    with pytest.raises(AppError):
        notes.upsert_block_note(db, "user", [], page=21)
    db.rpc.assert_not_called()
    with pytest.raises(AppError):
        notes.upsert_block_note(db, "user", [], page=1)
    db.rpc.return_value.execute.return_value.data = "page-row"
    notes.upsert_block_note(db, "user", [{"type": "paragraph"}], "course", 20)
    db.rpc.assert_called_with(
        "save_block_note",
        {
            "p_user_id": "user",
            "p_course_id": "course",
            "p_page": 20,
            "p_content": [{"type": "paragraph"}],
        },
    )


def test_guest_notebook_is_never_shared_off_device():
    api = create_app(get_settings().model_copy(update={"generation_worker_enabled": False}))
    db = MagicMock()
    api.dependency_overrides[get_db] = lambda: db
    api.dependency_overrides[get_current_user] = lambda: {"id": "guest", "is_guest": True}
    with TestClient(api) as client:
        assert client.put("/notes/block", json={"content": []}).status_code == 403
        assert client.get("/notes/block").status_code == 403
        assert client.get("/notes/block/pages").status_code == 403
    db.table.assert_not_called()
    db.rpc.assert_not_called()


@pytest.mark.parametrize("mime,ext", list(image_storage.IMAGE_EXTENSIONS.items()))
def test_note_images_keep_their_content_type(mime, ext):
    db = MagicMock()
    headers = {
        "png": b"\x89PNG\r\n\x1a\n",
        "jpg": b"\xff\xd8\xff",
        "webp": b"RIFF1234WEBP",
        "gif": b"GIF89a",
    }
    db.storage.get_bucket.return_value.public = False
    db.storage.from_.return_value.create_signed_url.return_value = {"signedURL": "temporary"}
    assert notes.upload_block_image(db, "u", headers[ext], mime) == "temporary"
    path, _, options = db.storage.from_.return_value.upload.call_args.args
    assert path.startswith("notes/u/") and path.endswith("." + ext)
    assert options["content-type"] == mime


def test_materials_keep_unicode_names_and_isolate_keys():
    db = MagicMock()
    with patch.object(files, "save_artifact", return_value={}) as save:
        for user in ["a", "b"]:
            files.store_file(db, user, "course", r"C:\Documents\第 3 周 讲义.pdf", b"%PDF demo")
            assert save.call_args.kwargs["file_name"] == "第 3 周 讲义.pdf"
        keys = [c.kwargs["storage_path"] for c in save.call_args_list]
        assert len(set(keys)) == 2 and all(k.isascii() for k in keys)


def test_bounded_read_rejects_large_empty_and_non_web_inputs():
    with patch.object(files, "MAX_UPLOAD_BYTES", 4):
        assert files.read_upload(BytesIO(b"abcd")) == b"abcd"
        source = BytesIO(b"abcde012345")
        with pytest.raises(AppError) as err:
            files.read_upload(source)
        assert err.value.status_code == 413 and source.tell() == 5
        with pytest.raises(AppError):
            files.read_upload(BytesIO(b""))
    with pytest.raises(AppError):
        files.store_url(MagicMock(), "student", "course", "file:///local/path")
