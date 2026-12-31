#!/usr/bin/env bash
# Runs the built web image the way Compose does and checks what only nginx
# decides: compression, cache headers, the visitor address passed to the
# API, request body sizes, and an access log without query strings. A stub `api` container echoes the headers nginx forwards.
#
#   scripts/ci/web-image-smoke.sh [image]   (default hedgerow-web:ci)
set -euo pipefail

IMAGE="${1:-hedgerow-web:ci}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# The API's own base image, so no other image is pulled.
NODE_IMAGE="$(sed -n 's/^FROM node:\([^ ]*\) AS runtime$/node:\1/p' "${ROOT}/Dockerfile.api")"
NAME="og-smoke-$$"
PORT="${SMOKE_PORT:-18080}"
BASE="http://127.0.0.1:${PORT}"

cleanup() {
  docker rm -f "${NAME}-web" "${NAME}-api" >/dev/null 2>&1 || true
  docker network rm "${NAME}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

docker network create "${NAME}" >/dev/null
docker run -d --name "${NAME}-api" --network "${NAME}" --network-alias api \
  --network-alias hedgerow-api "${NODE_IMAGE}" \
  node -e "require('http').createServer((q, s) => q.resume().on('end', () => s.end(JSON.stringify({ realIp: q.headers['x-real-ip'] })))).listen(3000)" \
  >/dev/null
docker run -d --name "${NAME}-web" --network "${NAME}" -p "127.0.0.1:${PORT}:8080" "${IMAGE}" >/dev/null

for _ in $(seq 1 30); do
  curl -fs -o /dev/null "${BASE}/" && break
  sleep 1
done
curl -fs -o /dev/null "${BASE}/" || {
  docker logs "${NAME}-web" >&2
  fail "web container did not answer"
}

header() { # header <name> <curl args...>
  local name="$1"
  shift
  curl -fs -o /dev/null -D - "$@" | tr -d '\r' | sed -n "s/^${name}: //Ip" | head -1
}

# Compression and caching of a hashed bundle.
main="$(curl -fs "${BASE}/" | grep -o 'main-[A-Za-z0-9_-]\{8\}\.js' | head -1)"
[[ -n "${main}" ]] || fail "index.html names no main bundle"
[[ "$(header Content-Encoding -H 'Accept-Encoding: gzip' "${BASE}/${main}")" == "gzip" ]] ||
  fail "${main} is not compressed"
[[ "$(header Cache-Control "${BASE}/${main}")" == *immutable* ]] ||
  fail "${main} is not cached as immutable"
[[ "$(header Cache-Control "${BASE}/index.html")" == no-store* ]] ||
  fail "index.html may be cached"
styles="$(curl -fs "${BASE}/" | grep -o 'styles-[A-Za-z0-9_-]\{8\}\.css' | head -1)"
[[ "$(header Content-Encoding -H 'Accept-Encoding: gzip' "${BASE}/${styles}")" == "gzip" ]] ||
  fail "${styles:-the stylesheet} is not compressed"
code="$(curl -s -o /dev/null -w '%{http_code}' "${BASE}/main-ZZZZZZZZ.js")"
[[ "${code}" == "404" ]] || fail "a missing bundle answered ${code}, not 404"
[[ -n "$(header Content-Security-Policy "${BASE}/${main}")" ]] ||
  fail "${main} lost the security headers"

# The visitor's address. This curl reaches nginx from the Docker network's
# gateway, a private address, so nginx takes the address the proxy forwards.
ip_for() {
  curl -fs -H "X-Forwarded-For: $1" "${BASE}/api/echo" | sed -n 's/.*"realIp":"\([^"]*\)".*/\1/p'
}
[[ "$(ip_for 203.0.113.7)" == "203.0.113.7" ]] || fail "forwarded visitor address not passed on"
[[ "$(ip_for 203.0.113.8)" == "203.0.113.8" ]] || fail "two visitors share one address"
# A visitor cannot pose as another by adding to the header: the proxy appends
# the address it saw, and that one is not trusted, so it wins.
[[ "$(ip_for '198.51.100.1, 203.0.113.9')" == "203.0.113.9" ]] ||
  fail "a forged X-Forwarded-For entry was believed"

# Body sizes: 1 MB anywhere, a journal photo up to 6 MB, and a restored backup larger.
big="$(mktemp)"
head -c 2000000 /dev/zero | tr '\0' 'x' >"${big}"
posted() { curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data-binary "@${big}" "${BASE}$1"; }
[[ "$(posted /api/gardens/g1/plantings)" == "413" ]] || fail "a 2 MB body passed nginx outside a restore"
[[ "$(posted /api/gardens/restore)" == "200" ]] || fail "a 2 MB backup did not reach the API"
[[ "$(posted /api/gardens/g1/journal/e1/photos)" == "200" ]] ||
  fail "a 2 MB journal photo did not reach the API"
head -c 7000000 /dev/zero | tr '\0' 'x' >"${big}"
[[ "$(posted /api/gardens/g1/journal/e1/photos)" == "413" ]] ||
  fail "a 7 MB journal photo passed nginx"
rm -f "${big}"
# A photo keeps the API's own caching, and the security headers.
[[ "$(header Cache-Control "${BASE}/api/gardens/g1/journal/photos/p1")" != *no-store* ]] ||
  fail "nginx stopped the browser keeping a journal photo"
[[ "$(header X-Content-Type-Options "${BASE}/api/gardens/g1/journal/photos/p1")" == "nosniff" ]] ||
  fail "a journal photo lost the security headers"

# Links carry tokens in their query; the access log keeps only the path.
curl -s -o /dev/null "${BASE}/reset-password?token=smoke-reset-secret"
curl -s -o /dev/null -H 'Referer: http://x/?token=smoke-referer-secret' \
  "${BASE}/api/calendar.ics?token=smoke-feed-secret"
logs="$(docker logs "${NAME}-web" 2>&1)"
[[ "${logs}" == *'"GET /api/calendar.ics HTTP/1.1"'* ]] || fail "the access log lost the path"
[[ "${logs}" != *secret* ]] || fail "a token reached the access log"

# API_ADDRESS names the API under another name, as on Unraid (ADR 0064).
docker run -d --name "${NAME}-web2" --network "${NAME}" -e API_ADDRESS=hedgerow-api:3000 \
  -p "127.0.0.1:$((PORT + 1)):8080" "${IMAGE}" >/dev/null
trap 'docker rm -f "${NAME}-web2" >/dev/null 2>&1 || true; cleanup' EXIT
for _ in $(seq 1 30); do
  curl -fs -o /dev/null "http://127.0.0.1:$((PORT + 1))/api/echo" && break
  sleep 1
done
curl -fs -o /dev/null "http://127.0.0.1:$((PORT + 1))/api/echo" ||
  fail "API_ADDRESS=hedgerow-api:3000 did not reach the API"

echo "web image smoke test passed (${IMAGE})"
