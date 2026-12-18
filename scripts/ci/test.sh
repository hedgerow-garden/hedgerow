#!/usr/bin/env bash
# Unit tests, once, locally and in CI: Vitest with coverage (every spec, the
# 80% gate on the domain libraries, and coverage/all for the whole codebase),
# then the Angular component tests of the web app and its libraries, which
# compile through Angular's own Vitest runner, then the per-area floors over both.
# Use `nx affected -t test` for a faster local pass.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

npm run test:coverage
npx nx run-many -t test -p tag:platform:browser
node scripts/ci/coverage-summary.js --check scripts/ci/coverage-floors.json
