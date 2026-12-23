#!/usr/bin/env bash
# Run in a development checkout. No persistent database, outbound API calls or publishing.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
python="${EXAM_PYTHON:-$root/.venv/bin/python}"
export NEXT_TELEMETRY_DISABLED=1 PYTHONDONTWRITEBYTECODE=1 ANONYMIZED_TELEMETRY=False
unset EXAM_LOCAL_PREVIEW EXAM_INSPECTION EXAM_SCREEN EXAM_PROFILE PW_CHANNEL
browser=0
stack=0
proxy=()
for arg in "$@"; do
  case "$arg" in
    --browser) browser=1 ;;
    --stack) browser=1; stack=1 ;;
    --nginx) browser=1; stack=1; proxy=(--nginx) ;;
    *) printf 'Usage: bash scripts/verify.sh [--browser|--stack|--nginx]\n' >&2; exit 2 ;;
  esac
done
[[ -x "$python" ]] || { echo "Create the Python environment as described in README.md." >&2; exit 1; }
cd "$root"
bash -n deploy.sh
(
  cd backend
  "$python" -m pip check
  "$python" -m ruff check app tests checks scripts ../scripts/release_check.py
  "$python" -m ruff format --check app tests checks scripts ../scripts/release_check.py
  "$python" -m pytest -q
  "$python" -m scripts.export_api --check
  cd tests/sql
  node --test --test-concurrency=1 ./*.test.cjs
)

cd "$root/frontend"
export NEXT_PUBLIC_API_URL=/gateway BACKEND_URL=http://127.0.0.1:8005 EXAM_DEV_PROXY=http://127.0.0.1:8005
export NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3210
node_modules/.bin/tsc --noEmit
node_modules/.bin/vitest run --maxWorkers=2
node --test preview/local.test.mjs
if [[ $browser == 0 ]]; then
  echo 'Local tests passed.'
  exit 0
fi

# Do not evict a running instance or target a different app.
"$python" - "$stack" <<'PY'
import socket, sys
for port in ([3210, 3213, 8005] if sys.argv[1] == "1" else [3210, 3213]):
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind(("127.0.0.1", port))
        except OSError as exc:
            raise SystemExit(f"Local port {port} is unavailable. No service has been stopped.") from exc
PY

export EXAM_LIGHT_DEV=1 RAYON_NUM_THREADS=2
export PLAYWRIGHT_URL=http://127.0.0.1:3210
node node_modules/next/dist/bin/next build
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3210 &
server=$!
stop_local_next() {
  kill -TERM "$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
}
trap stop_local_next EXIT
trap 'exit 130' INT TERM
for attempt in {1..60}; do
  kill -0 "$server"
  if curl --noproxy '*' --max-time 3 -fs "$PLAYWRIGHT_URL/login" >/dev/null; then break; fi
  if [[ $attempt == 60 ]]; then echo 'Local Next.js startup failed.' >&2; exit 1; fi
  sleep 1
done
for engine in chromium webkit; do
  PW_ENGINE="$engine" node node_modules/@playwright/test/cli.js test --workers=2 --fully-parallel
done
node preview/inspect.mjs
node preview/journey.mjs
if [[ $stack == 1 ]]; then
  cd "$root/backend"
  if [[ ${#proxy[@]} == 0 ]]; then
    "$python" -m checks.integration --browser
  else
    "$python" -m checks.integration --browser "${proxy[@]}"
  fi
fi
echo 'All requested checks passed.'
