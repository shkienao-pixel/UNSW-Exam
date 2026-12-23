#!/usr/bin/env bash
# VPS helper for the API. Runs no SQL. See docs/发布与验证.md before a release.
set -euo pipefail
domain=api.exammaster.tech
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mode="${1:---check}"

fail() { printf '%s\n' "$*" >&2; exit 1; }

bootstrap_host() {
  [[ "$EUID" = 0 ]] || fail "Run --bootstrap as root on the Ubuntu host."
  local dest="${APP_DIR:-/opt/exammaster}"
  apt-get update -q
  apt-get install -y certbot git curl python3
  command -v docker >/dev/null || apt-get install -y docker.io
  if ! docker compose version >/dev/null 2>&1 && ! command -v docker-compose >/dev/null; then
    if apt-cache show docker-compose-v2 >/dev/null 2>&1; then
      apt-get install -y docker-compose-v2
    else
      apt-get install -y docker-compose-plugin
    fi
  fi
  systemctl enable --now docker
  if [[ -d "$dest/.git" ]]; then
    git -C "$dest" pull --ff-only
  else
    git clone "${REPO:-https://github.com/shkienao-pixel/UNSW-Exam.git}" "$dest"
  fi
  if [[ ! -s /etc/letsencrypt/live/$domain/fullchain.pem ]]; then
    [[ -n "${CERTBOT_EMAIL:-}" ]] || fail "Set CERTBOT_EMAIL for the first HTTPS certificate."
    certbot certonly --standalone --email "$CERTBOT_EMAIL" --agree-tos --non-interactive -d "$domain"
  fi
  printf 'Checkout ready at %s. Configure backend/.env, data and migrations before running --check.\n' "$dest"
}

[[ $# -le 1 ]] || fail "Pass only one deployment mode."
case "$mode" in
  --bootstrap) bootstrap_host; exit 0 ;;
  --deploy|--check) cd "$root" ;;
  *) fail "Usage: bash deploy.sh [--check|--bootstrap|--deploy]" ;;
esac
[[ -f backend/.env ]] || fail "Configure backend/.env from backend/.env.example on the host first."
if docker compose version >/dev/null 2>&1; then
  compose=(docker compose)
elif command -v docker-compose >/dev/null; then
  compose=(docker-compose)
else
  fail "Docker Compose v2 or newer is required."
fi

# Never echo the expanded configuration. Secrets are passed only through stdin.
"${compose[@]}" config --format json | python3 scripts/release_check.py config
if [[ "$mode" = --check ]]; then
  printf '%s\n' 'Local configuration passed. Run backend/scripts/verify_schema.sql separately after migrations.'
  exit 0
fi

# Use this exact checkout. Build before replacing the running backend, then
# recreate the proxy so that it resolves the new service address.
"${compose[@]}" build backend
"${compose[@]}" up -d --wait --wait-timeout 180 backend
"${compose[@]}" run --rm --no-deps -T nginx nginx -t
"${compose[@]}" up -d --no-deps --force-recreate nginx
for attempt in {1..15}; do
  if curl --noproxy '*' --resolve "$domain:443:127.0.0.1" --max-time 6 -fsS "https://$domain/health" \
      | python3 scripts/release_check.py health; then
    printf 'Host HTTPS and database checks passed for https://%s/health\n' "$domain"
    exit 0
  fi
  if [[ "$attempt" != 15 ]]; then sleep 2; fi
done
fail "HTTPS or database health failed. Check the service logs before directing traffic to this release."
