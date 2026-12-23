"""No real credentials, students or providers. Exercise the installed SDK over loopback."""

import base64
import json
import socket
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from google import genai

from app.core.config import get_settings
from app.core.dependencies import get_current_user, get_db
from app.core.exceptions import AppError, InsufficientCreditsError
from app.main import create_app
from app.services import tutor_images as tutor
from app.services.bilingual import pair
from app.services.image_storage import MAX_BYTES, matches_image

PIXELS = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2O0AAAAASUVORK5CYII="
)
PNG = base64.b64decode(PIXELS)
ASK = "/courses/vision/generate/ask-image"
DRAW = "/generate/explain-with-image"
FORM = {"query_text": "Identify the shape."}
FILES = {"image_file": ("diagram.png", PNG, "image/png")}
PAIR = {"question": "How?", "answer": pair("One step at a time.", "一次一步。")}


@contextmanager
def local_model():
    calls = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            calls.append((self.path, req))
            if self.path.endswith(":generateContent"):
                result = {
                    "candidates": [
                        {
                            "content": {"role": "model", "parts": [{"text": "A pixel."}]},
                            "finishReason": "STOP",
                        }
                    ]
                }
            else:
                result = {
                    "id": "image-test",
                    "status": "completed",
                    "output_image": {"type": "image", "mime_type": "image/png", "data": PIXELS},
                }
            data = json.dumps(result).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    host, port = server.server_address
    thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    thread.start()
    make = genai.Client
    original = socket.socket.connect
    resolve = socket.getaddrinfo

    def only_here(sock, address):
        assert address == (host, port), "SDK attempted a non-local address"
        return original(sock, address)

    def only_this_host(name, *args, **kwargs):
        assert name in (host, host.encode()), "SDK attempted a non-local host"
        return resolve(name, *args, **kwargs)

    def client(*, api_key, http_options=None):
        return make(
            api_key="example-only",
            http_options={**(http_options or {}), "base_url": f"http://{host}:{port}"},
        )

    try:
        with (
            patch.object(genai, "Client", new=client),
            patch.object(socket.socket, "connect", only_here),
            patch.object(socket, "getaddrinfo", only_this_host),
            patch.dict("os.environ", {"NO_PROXY": host, "no_proxy": host}),
        ):
            yield calls
    finally:
        server.shutdown()
        thread.join(timeout=1)
        server.server_close()


@pytest.fixture
def api():
    instance = create_app(get_settings().model_copy(update={"generation_worker_enabled": False}))
    db = MagicMock()
    member = {"id": "learner", "is_guest": False}
    instance.dependency_overrides[get_current_user] = lambda: member
    instance.dependency_overrides[get_db] = lambda: db
    with (
        TestClient(instance) as client,
        patch("app.routers.visual.get_course"),
        patch.object(tutor, "get_api_key", return_value="test-only"),
        patch.object(tutor.credit_service, "get_balance", return_value=120) as balance,
        patch.object(tutor.credit_service, "change") as charge,
    ):
        yield client, member, balance, charge


def test_official_sdk_sends_image_and_returns_validated_diagram(api):
    client, _, _, charge = api
    with local_model() as calls:
        reply = client.post(ASK, data=FORM, files=FILES)
        assert reply.status_code == 200, (reply.text, calls)
        assert reply.json() == {
            "question": "Identify the shape.",
            "answer": "A pixel.",
            "image_url": None,
            "sources": [],
            "model_used": get_settings().gemini_text_model,
        }
        diagram = client.post(DRAW, json=PAIR)
        assert diagram.status_code == 200, (diagram.text, calls)
        assert diagram.json() == {"image_data_url": "data:image/png;base64," + PIXELS}
    assert len(calls) == 2
    assert calls[0][0].endswith(":generateContent")
    instruction = calls[0][1]["systemInstruction"]["parts"][0]["text"]
    assert "【English】" in instruction and "【中文】" in instruction
    prompt = calls[1][1]["input"]
    assert "One step at a time." in prompt and "【English】" not in prompt
    assert "English and Simplified Chinese" in prompt
    assert (
        base64.urlsafe_b64decode(calls[0][1]["contents"][0]["parts"][0]["inlineData"]["data"])
        == PNG
    )
    assert calls[1][0].endswith("/interactions")
    assert calls[1][1]["store"] is False
    assert charge.call_count == 2
    assert all(
        c.args[1:4] == ("learner", -20, "gen_ask") and c.kwargs["once"]
        for c in charge.call_args_list
    )
    assert charge.call_args_list[0].args[4] != charge.call_args_list[1].args[4]


def test_limits_and_account_checks_precede_model_and_spending(api):
    client, user, balance, charge = api
    with patch.object(genai, "Client") as provider:
        user["is_guest"] = True
        assert client.post(ASK, data=FORM, files=FILES).status_code == 403
        assert client.post(DRAW, json=PAIR).status_code == 403
        user["is_guest"] = False
        assert (
            client.post(
                ASK, data=FORM, files={"image_file": ("x.png", b"not an image", "image/png")}
            ).status_code
            == 422
        )
        assert client.post(DRAW, json={"question": " ", "answer": "text"}).status_code == 400
        with pytest.raises(AppError) as e:
            tutor.answer(MagicMock(), "owner", "Q", "image/png", b"x" * (MAX_BYTES + 1))
        assert e.value.status_code == 413
        balance.assert_not_called()
        balance.return_value = 19
        assert client.post(ASK, data=FORM, files=FILES).status_code == 402
        assert client.post(DRAW, json=PAIR).status_code == 402
        charge.assert_not_called()
        provider.assert_not_called()


def test_no_output_or_malformed_bytes_cannot_spend(api, caplog):
    client, _, _, charge = api
    with patch.object(genai, "Client") as provider:
        session = provider.return_value.__enter__.return_value
        session.models.generate_content.return_value.text = "  "
        assert client.post(ASK, data=FORM, files=FILES).status_code == 502
        session.models.generate_content.side_effect = RuntimeError("provider-secret")
        response = client.post(ASK, data=FORM, files=FILES)
        assert response.status_code == 502 and "provider-secret" not in response.text
        session.interactions.create.return_value.output_image.data = base64.b64encode(
            b"html"
        ).decode()
        assert client.post(DRAW, json=PAIR).status_code == 502
    assert "provider-secret" not in caplog.text
    charge.assert_not_called()


def test_fallback_only_bills_a_successful_standalone_diagram_and_preserves_inline_assistance(api):
    client, _, _, charge = api
    img = tutor.Diagram("image/png", PNG)
    with patch.object(tutor, "_render", side_effect=[None, img, img]) as render:
        assert client.post(DRAW, json=PAIR).status_code == 200
        assert render.call_count == 2
        storage = MagicMock()
        storage.storage.get_bucket.return_value.public = False
        files = storage.storage.from_.return_value
        files.create_signed_url.return_value = {"signedUrl": "attachment"}
        assert (
            tutor.optional_diagram(
                query="q", answer="a", gemini_key="test", supabase=storage, user_id="demo"
            )
            == "attachment"
        )
    charge.assert_called_once()


def test_concurrent_spend_failure_cannot_return_an_unpaid_result(api):
    client, _, _, charge = api
    charge.side_effect = InsufficientCreditsError(0, 20)
    with patch.object(tutor, "illustrate", return_value=tutor.Diagram("image/png", PNG)):
        response = client.post(DRAW, json=PAIR)
        assert response.status_code == 402 and "image_data_url" not in response.json()
        charge.assert_called_once()


def test_heic_is_supported_only_for_tutor_attachments():
    data = b"\x00\x00\x00\x18ftypheic"
    assert matches_image(data, "image/heic", allow_heic=True)
    assert not matches_image(data, "image/heic")
    assert not matches_image(b"incorrect", "image/heic", allow_heic=True)


def test_vision_can_consult_a_named_group_without_forwarding_its_storage_link(api):
    client, _, _, charge = api
    prefix = "app.harness.context_builders.default."
    hit = {
        "artifact_id": 12,
        "file_name": "lab.pdf",
        "storage_url": "https://files.example.test/private",
        "content": "Selected evidence.",
    }
    with (
        local_model() as calls,
        patch(prefix + "_resolve_artifact_ids", return_value=[12]) as scope,
        patch(prefix + "search_chunks", return_value=[hit]) as search,
    ):
        reply = client.post(
            ASK,
            data={
                **FORM,
                "scope_set_id": "13",
                "context_mode": "materials",
                "require_context": "true",
            },
            files=FILES,
        )
    assert reply.status_code == 200, reply.text
    assert scope.call_args.args[1:] == ("learner", "vision", 13, None)
    assert search.call_args.kwargs["artifact_ids"] == [12]
    assert reply.json()["sources"][0]["artifact_id"] == 12
    payload = json.dumps(calls)
    assert "Selected evidence." in payload and "files.example.test" not in payload
    charge.assert_called_once()


def test_missing_required_vision_sources_leave_the_wallet_untouched(api):
    client, _, _, charge = api
    with (
        patch(
            "app.harness.context_builders.default.get_all_accessible_artifact_ids", return_value=[]
        ),
        patch.object(genai, "Client") as provider,
    ):
        reply = client.post(
            ASK, data={**FORM, "context_mode": "materials", "require_context": "true"}, files=FILES
        )
    assert reply.status_code == 422 and reply.json()["detail"] == "NO_STUDY_MATERIAL"
    provider.assert_not_called()
    charge.assert_not_called()


def test_one_file_endpoints_require_members_and_never_charge_for_inaccessible_material(api):
    client, member, _, charge = api
    stream_url = "/courses/vision/generate/ask/file/12/stream"
    image_url = ASK + "/file/12"
    body = {"question": "Explain the diagram."}
    prefix = "app.harness.context_builders.default."
    with (
        patch("app.routers.generate.get_course"),
        patch("app.harness.streaming.get_api_key", return_value="demo"),
        patch(prefix + "filter_accessible_artifact_ids", return_value=[]) as allowed,
        patch(prefix + "get_all_accessible_artifact_ids") as all_files,
        patch.object(genai, "Client") as provider,
    ):
        assert client.post(stream_url, json={**body, "scope_set_id": 5}).status_code == 422
        assert client.post(stream_url.replace("file/12", "file/0"), json=body).status_code == 422
        response = client.post(stream_url, json=body)
        assert "NO_STUDY_MATERIAL" in response.text
        assert client.post(image_url, data=FORM, files=FILES).status_code == 422
        assert allowed.call_count == 2
        for call in allowed.call_args_list:
            assert call.args[1:] == ("learner", [12])
            assert call.kwargs == {"course_id": "vision"}
        member["is_guest"] = True
        assert client.post(stream_url, json=body).status_code == 403
        assert client.post(image_url, data=FORM, files=FILES).status_code == 403
    all_files.assert_not_called()
    charge.assert_not_called()
    provider.assert_not_called()


def test_image_question_from_file_uses_the_right_reference(api):
    client, _, _, charge = api
    prefix = "app.harness.context_builders.default."
    hit = {
        "artifact_id": 12,
        "file_name": "lab.pdf",
        "storage_url": "https://files.example.test/private",
        "content": "Week two.",
    }
    with (
        local_model() as calls,
        patch(prefix + "filter_accessible_artifact_ids", return_value=[12]),
        patch(prefix + "search_chunks", return_value=[hit]) as search,
    ):
        result = client.post(ASK + "/file/12", data=FORM, files=FILES)
    assert result.status_code == 200
    assert result.json()["sources"][0]["artifact_id"] == 12
    assert search.call_args.kwargs["artifact_ids"] == [12]
    payload = json.dumps(calls)
    assert "Week two." in payload and "files.example.test" not in payload
    charge.assert_called_once()
