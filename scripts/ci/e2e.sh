#!/usr/bin/env bash
# CI `e2e` job: Postgres + seed + API + production web + live api-e2e HTTP + Playwright Chromium.
# GitHub Actions supplies Postgres and the S3 photo store (SeaweedFS) as
# services; locally this script starts docker compose `postgres` and
# `photos-s3` when ports 5432 and 8333 are not already accepting connections.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

# Own database so test data never lands in the one the Docker app uses.
export DATABASE_URL="${DATABASE_URL:-postgresql://open_garden:open_garden@localhost:5432/open_garden_e2e}"
# Specs that write to the database read this, not DATABASE_URL: Nx loads .env
# into every task, and there DATABASE_URL is the Docker app's own database.
export E2E_DATABASE_URL="${DATABASE_URL}"
export SEED_DEMO_USERS="${SEED_DEMO_USERS:-true}"
export CORS_ORIGIN="${CORS_ORIGIN:-http://localhost:4200}"
export PLACE_PROVIDER="${PLACE_PROVIDER:-fixture}"
# Push reminders on, with a key pair made for this run (never committed).
if [[ -z "${VAPID_PUBLIC_KEY:-}" ]]; then
  VAPID_PAIR="$(node -e "const k=require('web-push').generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)")"
  export VAPID_PUBLIC_KEY="${VAPID_PAIR%% *}"
  export VAPID_PRIVATE_KEY="${VAPID_PAIR##* }"
fi
export CI="${CI:-true}"

API_PID=""
WEB_PID=""

cleanup() {
  if [[ -n "${WEB_PID}" ]]; then
    pkill -P "${WEB_PID}" 2>/dev/null || true
    kill "${WEB_PID}" 2>/dev/null || true
  fi
  if [[ -n "${API_PID}" ]]; then
    pkill -P "${API_PID}" 2>/dev/null || true
    kill "${API_PID}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

port_open() {
  local port="$1"
  if command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "${port}" >/dev/null 2>&1
  else
    bash -c "echo >/dev/tcp/127.0.0.1/${port}" >/dev/null 2>&1
  fi
}

docker_ready() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1
}

start_docker() {
  local os
  os="$(uname -s)"
  case "${os}" in
    Darwin)
      echo "Starting Docker Desktop"
      open -a Docker
      ;;
    Linux)
      if command -v systemctl >/dev/null 2>&1 && systemctl start docker >/dev/null 2>&1; then
        echo "Started docker via systemctl"
      elif command -v sudo >/dev/null 2>&1 && sudo -n systemctl start docker >/dev/null 2>&1; then
        echo "Started docker via sudo systemctl"
      else
        echo "Could not start the Docker daemon automatically. Start Docker and re-run."
        exit 1
      fi
      ;;
    *)
      echo "Start Docker manually on ${os}, then re-run."
      exit 1
      ;;
  esac
}

ensure_docker() {
  # Only start Docker for local e2e. CI provides a Postgres service and must
  # not launch Docker Desktop / the host daemon.
  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then
    return 0
  fi
  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker CLI not found. Install Docker Desktop and re-run."
    exit 1
  fi
  if docker_ready; then
    echo "Docker is running"
    return 0
  fi
  start_docker
  echo "Waiting for Docker to become ready"
  for _ in $(seq 1 60); do
    if docker_ready; then
      echo "Docker is ready"
      return 0
    fi
    sleep 2
  done
  echo "Docker did not become ready"
  exit 1
}

ensure_postgres() {
  if port_open 5432; then
    echo "Postgres already listening on :5432"
    return 0
  fi
  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then
    echo "Postgres is not reachable on :5432 in GitHub Actions"
    exit 1
  fi
  echo "Starting Postgres via docker compose"
  docker compose up -d postgres
  for _ in $(seq 1 30); do
    if docker compose exec -T postgres pg_isready -U open_garden -d open_garden >/dev/null 2>&1; then
      echo "Postgres is ready"
      return 0
    fi
    sleep 1
  done
  echo "Postgres did not become ready"
  exit 1
}

# The S3 server api-process.spec.ts starts a second API against (ADR 0063);
# the main API keeps photos in Postgres, the default.
ensure_photo_store() {
  if port_open 8333; then
    echo "S3 photo store already listening on :8333"
    return 0
  fi
  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then
    echo "The S3 photo store is not reachable on :8333 in GitHub Actions"
    exit 1
  fi
  echo "Starting the S3 photo store via docker compose"
  docker compose up -d --wait photos-s3
}

# A server left from an earlier run would answer the readiness check, so the
# tests would run against an old build; nx serve then exits as well (#214).
ensure_port_free() {
  local port="$1"
  if port_open "${port}"; then
    echo "Port ${port} is already in use, probably by an API or web app from an earlier run."
    echo "Stop it first, for example: fuser -k ${port}/tcp   (or: lsof -ti:${port} | xargs kill)"
    exit 1
  fi
}

show_api_log() {
  if [[ -s "${API_LOG:-}" ]]; then
    echo "--- last 200 lines of the API log (${API_LOG}) ---"
    tail -n 200 "${API_LOG}"
  fi
}

wait_for_services() {
  local web api proxy
  for _ in $(seq 1 90); do
    web="$(curl -s -o /dev/null -w "%{http_code}" http://localhost:4200 || true)"
    api="$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/plants || true)"
    proxy="$(curl -s -o /dev/null -w "%{http_code}" http://localhost:4200/api/plants || true)"
    if [[ "${web}" == "200" && "${api}" == "401" && "${proxy}" == "401" ]]; then
      echo "Services ready (web=${web} api=${api} proxy=${proxy})"
      return 0
    fi
    sleep 2
  done
  echo "Services did not become ready (web=${web:-?} api=${api:-?} proxy=${proxy:-?})"
  show_api_log
  exit 1
}

if ! port_open 5432 || ! port_open 8333; then
  ensure_docker
fi
ensure_postgres
ensure_photo_store

if [[ -n "${PLAYWRIGHT_CHROMIUM_EXECUTABLE:-}" ]]; then
  # A Chromium already on this machine (playwright.config.ts launches it).
  echo "Using Chromium at ${PLAYWRIGHT_CHROMIUM_EXECUTABLE}"
else
  npx playwright install chromium
  # The system libraries Chromium needs are usually present already (GitHub's
  # Ubuntu image lacks only optional fonts), and apt costs ~40 s. Install them
  # only when the browser cannot start without them.
  if [[ "$(uname -s)" == "Linux" ]] &&
    ! node -e "require('@playwright/test').chromium.launch().then((b) => b.close())" 2>/dev/null; then
    npx playwright install-deps chromium
  fi
fi

node scripts/ci/ensure-database.js
npx nx run api:sync-plants --output-style=static
# Each run starts with no failed sign-ins on record (ADR 0066). Every test
# comes from one client IP, so a second run within 15 minutes would otherwise
# meet the first run's failures in the per-IP limit.
node -e "
  const { Client } = require('pg');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  client.connect().then(() => client.query('delete from auth_failures')).finally(() => client.end());
"

ensure_port_free 3000
ensure_port_free 4200

# Run the API from the same esbuild bundle the Docker image ships.
node scripts/docker/build-api.mjs >/dev/null
# API_DOCS: api-docs-http.spec.ts reads the docs; an API serves them only when asked.
API_ENV=(PORT=3000 API_DOCS=true)
API_NODE_ARGS=(--enable-source-maps)
if [[ "${E2E_COVERAGE:-}" == "1" ]]; then
  # Record which API code the live HTTP and Playwright suites exercise.
  rm -rf coverage/e2e
  mkdir -p coverage/e2e/v8
  API_ENV+=("NODE_V8_COVERAGE=${ROOT}/coverage/e2e/v8")
  API_NODE_ARGS+=(--import ./scripts/ci/coverage-flush.mjs)
  # And which web app code Playwright runs in Chromium (#365): the same
  # production build, with source maps the page never references.
  export E2E_WEB_COVERAGE_DIR="${ROOT}/coverage/e2e/web"
  WEB_CONFIGURATION=production-sourcemaps
fi
# The API logs every request. Written to the job log, those lines slowed every
# request in CI (a slow pipe) and buried the test output, so they go to a file:
# its tail is printed when something fails, and CI uploads it.
API_LOG="${ROOT}/e2e-api.log"
env "${API_ENV[@]}" node "${API_NODE_ARGS[@]}" dist/api-runtime/main.js >"${API_LOG}" 2>&1 &
API_PID=$!

PORT=4200 npx nx serve web --configuration="${WEB_CONFIGURATION:-production}" --host=0.0.0.0 --port=4200 &
WEB_PID=$!

wait_for_services
if [[ "${E2E_STACK_ONLY:-}" == "1" ]]; then
  # `npm run e2e:stack`: keep the seeded stack running for `npm run e2e:only`.
  echo "Stack ready: web http://localhost:4200, API http://localhost:3000. Ctrl-C stops both."
  echo "API log: ${API_LOG} (tail -f it to follow requests)"
  wait "${WEB_PID}"
  exit 0
fi
# One Postgres and one pipeline lock. Live HTTP and Playwright share both,
# so they run one after the other.
LIVE_STATUS=0
PW_STATUS=0
# CI splits Playwright across jobs (E2E_SHARD=1/3 ... 3/3; #410). Each job has
# its own stack. The live HTTP suites run once, in the last shard: Playwright
# shards by test order, and the later specs are the lighter ones.
PW_ARGS=()
if [[ -n "${E2E_SHARD:-}" ]]; then
  PW_ARGS=("--shard=${E2E_SHARD}")
fi
if [[ -z "${E2E_SHARD:-}" || "${E2E_SHARD%/*}" == "${E2E_SHARD#*/}" ]]; then
  E2E_LIVE=1 npx nx test api-e2e --skip-nx-cache --output-style=static || LIVE_STATUS=$?
  # These disturb the other live specs (they start and stop a second API and
  # kill the API's database connections), so they run alone after them.
  E2E_LIVE=1 E2E_ALONE=1 npx vitest run --config vitest.config.mts \
    apps/api-e2e/src/api-process.spec.ts || LIVE_STATUS=$?
fi
# ${a[@]+...}: an empty array is "unbound" under set -u in macOS bash 3.2.
npx nx e2e web-e2e --output-style=static -- ${PW_ARGS[@]+"${PW_ARGS[@]}"} --project=chromium ||
  PW_STATUS=$?
# The timing specs, after the others and one at a time, so they time the page
# rather than the browsers beside it (playwright.config.ts, project "load"). A
# shard may hold none of them.
PW_REPORT_DIR=playwright-report/load npx nx e2e web-e2e --output-style=static -- \
  ${PW_ARGS[@]+"${PW_ARGS[@]}"} --project=load --pass-with-no-tests || PW_STATUS=$?
# Burn-in: the browser specs a change adds or edits (E2E_BURN_IN, separated by
# spaces; CI sets it on one shard of a pull request) run five more times, so a
# test that passes only sometimes fails before it merges (AGENTS.md).
BURN_STATUS=0
if [[ -n "${E2E_BURN_IN:-}" ]]; then
  read -r -a BURN_SPECS <<<"${E2E_BURN_IN}"
  echo "Burn-in, 5 runs each: ${BURN_SPECS[*]}"
  npx playwright test --config=apps/web-e2e/playwright.config.ts --repeat-each=5 \
    "${BURN_SPECS[@]}" || BURN_STATUS=$?
fi
if [[ "${E2E_COVERAGE:-}" == "1" ]]; then
  # Stop the API cleanly so Node writes its coverage, then map it and the
  # browser's to the sources (the web server is still up to serve source maps).
  kill -TERM "${API_PID}" 2>/dev/null || true
  wait "${API_PID}" 2>/dev/null || true
  API_PID=""
  node scripts/ci/coverage-e2e.mjs coverage/e2e/v8 coverage/e2e/coverage-final.json \
    "${E2E_WEB_COVERAGE_DIR}" || true
fi
if [[ "${LIVE_STATUS}" -ne 0 || "${PW_STATUS}" -ne 0 || "${BURN_STATUS}" -ne 0 ]]; then
  show_api_log
  echo "e2e failed (live HTTP=${LIVE_STATUS} playwright=${PW_STATUS} burn-in=${BURN_STATUS})"
  exit 1
fi
