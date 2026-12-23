"""Short-lived URLs for a trusted list of application storage keys."""

from __future__ import annotations

import logging

from supabase import Client

logger = logging.getLogger(__name__)
LIFETIME = 3600


def sign_paths(db: Client, bucket: str, paths: list[str]) -> dict[str, str]:
    if not paths:
        return {}
    result = {}
    for offset in range(0, len(paths), 100):
        batch = paths[offset : offset + 100]
        try:
            store = db.storage.from_(bucket)
            if len(batch) == 1:
                links = [
                    {**store.create_signed_url(batch[0], expires_in=LIFETIME), "path": batch[0]}
                ]
            else:
                links = store.create_signed_urls(batch, expires_in=LIFETIME)
            # Match by object key, since errors and ordering are per object.
            for item in links:
                url = item.get("signedURL") or item.get("signedUrl") or item.get("signed_url")
                if (
                    not item.get("error")
                    and isinstance(url, str)
                    and url
                    and item.get("path") in batch
                ):
                    result[item["path"]] = url
        except Exception as exc:
            logger.warning("File signing was unavailable (%s)", type(exc).__name__)
    return result
