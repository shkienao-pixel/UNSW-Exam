"""Check local deployment inputs without printing environment values or provider errors."""

import json
import ssl
import sys
from pathlib import Path
from urllib.parse import urlsplit


def validate_config(config: dict) -> None:
    services = config["services"]
    env = services["backend"]["environment"]
    required = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "JWT_SECRET"]
    missing = [name for name in required if not (env.get(name) or "").strip()]
    if missing:
        raise SystemExit("Missing backend settings: " + ", ".join(missing))
    if env.get("APP_ENV") != "production":
        raise SystemExit("The VPS configuration needs APP_ENV=production.")
    admins = [
        token.strip()
        for token in [
            env.get("ADMIN_SECRET") or "",
            *(env.get("ADMIN_SECRET_EXTRA") or "").split(","),
        ]
    ]
    if not admins[0] or "change-me-in-production" in admins:
        raise SystemExit("Configure a private ADMIN_SECRET.")
    url = urlsplit(env["SUPABASE_URL"])
    if url.scheme not in ("https", "http") or not url.hostname:
        raise SystemExit("Check SUPABASE_URL.")
    if not (env.get("API_KEY_ENCRYPTION_KEY") or "").strip():
        print("Provider key saves are disabled without API_KEY_ENCRYPTION_KEY.", file=sys.stderr)
    certificate = next(
        v["source"]
        for v in services["nginx"]["volumes"]
        if v.get("type") == "bind" and v["target"] == "/etc/letsencrypt" and v.get("read_only")
    )
    path = Path(certificate) / "live" / "api.exammaster.tech"
    try:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(path / "fullchain.pem", path / "privkey.pem", password="")
    except (OSError, ValueError) as exc:
        raise SystemExit("Cannot load the matching HTTPS certificate and private key.") from exc


def main() -> None:
    try:
        data = json.load(sys.stdin)
        if sys.argv[1:] == ["config"]:
            validate_config(data)
        elif sys.argv[1:] == ["health"]:
            if data.get("status") != "ok" or data.get("supabase") != "connected":
                raise SystemExit(1)
        else:
            raise SystemExit("Expected config or health.")
    except (KeyError, ValueError, StopIteration, TypeError, AttributeError):
        raise SystemExit("Could not verify the service response.") from None


if __name__ == "__main__":
    main()
