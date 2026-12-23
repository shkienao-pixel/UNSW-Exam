"""Provider credentials. Responses contain metadata only."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from supabase import Client

from app.core.admin_access import require_admin
from app.core.dependencies import get_db
from app.services import llm_key_service as keys

router = APIRouter(dependencies=[Depends(require_admin)])


class ApiKeyCreate(BaseModel):
    provider: str
    api_key: str
    label: str | None = None


@router.get("/api-keys")
def list_api_keys(supabase: Client = Depends(get_db)) -> list[dict[str, Any]]:
    return keys.list_keys(supabase)


@router.post("/api-keys", status_code=201)
def create_api_key(body: ApiKeyCreate, supabase: Client = Depends(get_db)) -> dict[str, Any]:
    return keys.manage_key(
        supabase, "add", provider=body.provider, credential=body.api_key, label=body.label
    )


@router.patch("/api-keys/{key_id}/activate")
def activate_api_key(key_id: int, supabase: Client = Depends(get_db)) -> dict[str, Any]:
    return keys.manage_key(supabase, "activate", key_id=key_id)


@router.delete("/api-keys/{key_id}")
def delete_api_key(key_id: int, supabase: Client = Depends(get_db)) -> dict[str, Any]:
    return keys.manage_key(supabase, "delete", key_id=key_id)
