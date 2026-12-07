# ADR 0014: Streamlined end-to-end suites

## Status

Accepted

## Context

Spec 012 requires a faster, non-flaky gated e2e job that still covers gardener-facing journeys. Today Playwright registers users through the UI, keeps HTTP-only proofs in the browser runner, retries once on CI, serves the Angular **development** app, and runs `pipeline-*` only after every other Chromium file (`dependencies: ['chromium']`). Traces are `on-first-retry`, which saves nothing if retries are turned off.

## Decision

1. **Session**: Unique user per check via existing `POST /api/auth/register` on the Playwright context (cookie on `:4200`). UI register/login only when that screen is the behavior under test.
2. **Layering**: Request/response-only checks move to `apps/api-e2e` and run when `E2E_LIVE=1`. Zod smokes stay in `npm test`. Gated `nx test api-e2e` uses `--skip-nx-cache` so a skip-mode `npm test` cache cannot stand in for live proofs.
3. **Catalog isolation**: No Playwright pipeline project. Mutating checks use unique plant names and restore `sourceOrder` to `['fixture']`. Live HTTP finishes before Playwright so they do not share the single running-pipeline lock.
4. **Runtime**: `nx serve web --configuration=production` in `e2e.sh`; `retries: 0`; `trace`/`screenshot` retain on failure. Playwright `serviceWorkers: 'block'` so `page.route` still intercepts `/api` (production SW would otherwise bypass Playwright routes; gardener IndexedDB offline path is unchanged).
5. **Speed**: Record CI wall-clock baseline; ship only if ≥40% faster **and** under 15 minutes.

## Consequences

+ First-try red means a real failure. CI uploads the HTML report and traces when the e2e job fails.
+ HTTP proofs do not pay browser startup; UI files are not serialized behind pipeline.
+ Unique users avoid cross-check leaks (lists, favorites, sharing).
- Live HTTP is skipped in the coverage run inside `verify` (must run `e2e` to execute it).
- Global catalog remains one table; isolation is naming + restore, not a second database.
- `apps/web-e2e/src/pipeline-helpers.ts` stays for pipeline **UI** idle waits; HTTP pipeline proofs live in `api-e2e`.
- CI Playwright used 2 workers so one Postgres would not be overrun. Expect timeout is 15s.

## Update (November 2026)

CI now runs Playwright on 4 workers, as locally (#194). Measured on the e2e job:

| | 2 workers (#191) | 4 workers (#194) |
|---|---|---|
| Playwright (85 tests) | 4.4 min | 3.1 min |
| Sum of test times | 509 s | 727 s |
| Whole e2e job | 7 min 8 s | 4 min 27 s |

Each test is slower on 4 workers (median 6.7 s to 8.8 s) because the 4-CPU
runner is shared with the API, the web server, and Postgres, but none failed,
and every test makes its own user and property, so they share no rows. The
same change dropped the per-run `apt` install (only optional fonts were
missing) and the second unit-test run for the coverage table. If the suite
grows flaky under load, try 3 workers before going back to 2.

**Sharded across runners (#410, December 2026).** By then Playwright ran
118 tests in about 3.1 min, and the e2e job (4 min 41 s) set how long every
pull request and the merge queue waited. CI now splits Playwright across three
runners (`--shard`), each with its own seeded stack and still 4 workers. A last
job keeps the required `e2e` name: it passes when the diff needs no browsers,
fails when a shard did, and merges the shards' API coverage for the
changed-lines gate.

Playwright shards by test order, not duration, and the heavier specs sort
first: with two shards the first held 394 s of test time and the second 278 s,
and the first shard also ran the live HTTP suites. Push to a green `e2e` went
from 281 s to only 248 s. With three shards the test time splits 279/224/168 s,
and the live HTTP suites run in the last, lightest one. A fourth shard would
save about 15 s more for another stack's worth of runner time. `npm run e2e`
still runs everything in one go.
