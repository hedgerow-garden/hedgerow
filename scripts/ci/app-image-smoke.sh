#!/usr/bin/env bash
# Runs the one-container image (Dockerfile.app, ADR 0064) against a throwaway
# Postgres and checks what only that image decides: the app and API answer
# through nginx on one port, the API cannot be reached on its own port, a stop
# is clean, and the container stops when either the API or nginx is killed,
# so Docker's restart policy can bring it back.
#
#   scripts/ci/app-image-smoke.sh [image]   (default hedgerow-app:ci)
set -euo pipefail

IMAGE="${1:-hedgerow-app:ci}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# The same Postgres as deploy/compose.yaml, pinned by digest.
POSTGRES_IMAGE="$(sed -n 's/^ *image: \(postgres:[^ ]*\)$/\1/p' "${ROOT}/deploy/compose.yaml")"
NAME="hg-app-smoke-$$"
PORT="${SMOKE_PORT:-18090}"
BASE="http://127.0.0.1:${PORT}"

cleanup() {
  docker rm -f "${NAME}-app" "${NAME}-pg" >/dev/null 2>&1 || true
  docker network rm "${NAME}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  docker logs "${NAME}-app" 2>&1 | tail -30 >&2 || true
  exit 1
}

state() { docker inspect -f "{{.State.$1}}" "${NAME}-app"; }

# until_true <seconds> <command...>: retries once a second.
until_true() {
  local limit="$1"
  shift
  for _ in $(seq 1 "${limit}"); do
    "$@" && return 0
    sleep 1
  done
  return 1
}

healthy() { curl -fs --max-time 5 -o /dev/null "${BASE}/api/health"; }
stopped() { [[ "$(state Running)" == false ]]; }

start_app() {
  docker rm -f "${NAME}-app" >/dev/null 2>&1 || true
  docker run -d --name "${NAME}-app" --network "${NAME}" --init \
    --cap-drop ALL --security-opt no-new-privileges:true \
    -p "127.0.0.1:${PORT}:8080" \
    -e "DATABASE_URL=postgresql://hedgerow:smoke@${NAME}-pg:5432/hedgerow" \
    -e PLACE_PROVIDER=fixture "${IMAGE}" >/dev/null
  until_true 120 healthy || fail "the app did not become healthy"
}

docker network create "${NAME}" >/dev/null
docker run -d --name "${NAME}-pg" --network "${NAME}" -e POSTGRES_USER=hedgerow \
  -e POSTGRES_PASSWORD=smoke -e POSTGRES_DB=hedgerow "${POSTGRES_IMAGE}" >/dev/null
until_true 60 docker exec "${NAME}-pg" pg_isready -q -U hedgerow -d hedgerow ||
  fail "Postgres did not start"

start_app
curl -fs --max-time 5 "${BASE}/" | grep -q '<og-root' || fail "the page is not the app"
curl -fsI --max-time 5 "${BASE}/" | grep -qi '^content-security-policy:' ||
  fail "nginx's security headers are missing"
# The API listens on 127.0.0.1 inside the container only.
if docker run --rm --network "${NAME}" --entrypoint sh "${POSTGRES_IMAGE}" \
  -c "wget -q -T 5 -O /dev/null http://${NAME}-app:3000/api/health"; then
  fail "the API answers on its own port from outside the container"
fi

started=$(date +%s)
docker stop -t 20 "${NAME}-app" >/dev/null
[[ "$(state ExitCode)" == 0 ]] || fail "a stop exited with $(state ExitCode), not 0"
(($(date +%s) - started < 15)) || fail "a stop took until Docker killed it"

for part in 'node dist/main.js' 'nginx: master'; do
  start_app
  pid="$(docker exec "${NAME}-app" pgrep -f -o "^${part}")"
  docker exec "${NAME}-app" kill -9 "${pid}"
  until_true 15 stopped || fail "killing ${part} left the container running"
  [[ "$(state ExitCode)" != 0 ]] || fail "killing ${part} stopped the container as if asked"
done

echo "hedgerow-app smoke test passed"
