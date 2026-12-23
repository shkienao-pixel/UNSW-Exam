"""Keep the public surface from 37e7bd9 available to existing clients.

The compact baseline records names and requiredness. It does not replace tests of
actual payloads, auth, content or billing semantics.
"""

import json
from pathlib import Path

import pytest

from app.main import app

baseline = json.loads(Path(__file__).with_name("contracts").joinpath("v1.json").read_text())
schema = app.openapi()


def _check(old, current):
    expected = {p.rstrip("!") for p in old.split()}
    allowed_required = {p for p in old.split() if p.endswith("!")}
    keys = {p.rstrip("!") for p in current}
    assert not (expected - keys), f"Removed input or property: {expected - keys}"
    extra = {p for p in current if p.endswith("!")} - allowed_required
    assert not extra, f"Unexpected required field: {extra}"


@pytest.mark.parametrize("signature", baseline["operations"])
def test_public_operation_remains_compatible(signature):
    method, path = signature.split(" ", 1)
    op = schema["paths"][path][method.lower()]
    params = [
        p["in"] + "/" + p["name"] + ("!" if p.get("required") else "")
        for p in op.get("parameters", [])
    ]
    if "requestBody" in op:
        body = op["requestBody"]
        params.extend(
            "body/" + kind + ("!" if body.get("required") else "") for kind in body["content"]
        )
    _check(baseline["operations"][signature], params)


@pytest.mark.parametrize("name", baseline["models"])
def test_v1_shape_remains_present(name):
    model = schema["components"]["schemas"][name]
    fields = [
        p + ("!" if p in model.get("required", ()) else "") for p in model.get("properties", {})
    ]
    _check(baseline["models"][name], fields)


def test_admin_materials_preserve_the_public_file_fields():
    schemas = schema["components"]["schemas"]
    for field, info in schemas["ArtifactOut"]["properties"].items():
        assert info == schemas["AdminArtifactOut"]["properties"][field]
