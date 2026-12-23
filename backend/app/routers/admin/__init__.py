"""Administration endpoints grouped by the same domains as the console."""

from fastapi import APIRouter

from . import catalog, extraction, invites, keys, materials, orders, users
from .materials import _VALID_DOC_TYPES as _VALID_DOC_TYPES

router = APIRouter()
for group in (materials, extraction, users, catalog, invites, keys, orders):
    router.include_router(group.router)
