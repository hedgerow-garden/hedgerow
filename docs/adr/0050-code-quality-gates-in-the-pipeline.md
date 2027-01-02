# ADR 0050: Code quality gates stay in the pipeline, not in a hosted service

## Status

Accepted.

## Context

CI already ran CodeQL, gitleaks, npm audit and Trivy, an 80% coverage gate
on the domain libraries, and per-area coverage floors. Three gaps were left:

- **Coverage of new code.** The 80% gate measures only the domain libraries,
  and the floors are averages. A pull request could add untested code to
  `apps/web` (half the codebase, at 52%) or `apps/api` as long as the average
  held. The floors had also fallen behind: `libs/seasonal-plantings` was at 87%
  with a floor of 66.
- **Code smells.** ESLint used typescript-eslint's `recommendedTypeChecked`
  rules only, and warnings never failed a build.
- **Depth of SAST.** CodeQL ran its default queries only.
- **Clean code.** A measurement found consistent names (3 exceptions), 1%
  duplicated lines (jscpd), and almost no dead code (knip). The gaps: half
  of the exported functions and classes had no doc comment (59% in
  libraries), and some functions take six to eight positional parameters.
- **Test time.** The unit suite took 32 s. 26 s of that was database specs:
  each PGlite database ran initdb (1.3 s) before its migrations (0.3 s), and
  each test file started its own worker and loaded the WebAssembly again.

SonarQube Cloud (SonarCloud) covers the first four, but it needs a `SONAR_TOKEN`
secret, and GitHub gives no secrets to pull requests from forks. That is how
gitleaks-action and CodeQL's default setup blocked every outside contribution
(#352, #353). SonarQube Community Build, self-hosted, does not comment on pull
requests. Both would also repeat CodeQL, ESLint, and the coverage gate.
Semgrep needs no token, but its general rules overlap CodeQL.

## Decision

1. **Changed-lines coverage gate.** On a pull request, the `e2e` job fails if
   under 80% of the executable lines the pull request adds or changes ran in
   a unit, component, or live test. It reuses `verify`'s coverage report, so
   no tests run twice, and it annotates untested lines on the diff.
   Annotations need no write token, so they work on pull requests from forks.
   The floors were raised to current numbers, and a run says when an area has
   risen two points above its floor.
2. **SonarJS rules in ESLint.** `eslint-plugin-sonarjs` and typescript-eslint's
   `strictTypeChecked` rules run in the existing lint step, and a warning
   fails it. Rules that would remove guards against untrusted data are off,
   and the config says why for each: values from the database, JSON, and
   IndexedDB are typed as their schema says, not as they arrive. Cognitive
   complexity is limited to 15; the 21 functions already above that each
   carry a `ponytail:` disable that names their score.
3. **CodeQL `security-extended`** in the app and in hedgerow-data.
4. **Names, docs, and dead code in lint.** typescript-eslint's
   `naming-convention`; `eslint-plugin-jsdoc` requires a doc comment on a
   library's exported functions and classes (files that predate it are listed
   in the config and come off as they are documented); knip fails `verify` on
   unused files, exports, and dependencies (about 2 s). `AGENTS.md`, "Clean
   code and design", says what review checks beyond them.
5. **Faster unit tests.** `createTestDb()` loads an empty PGlite cluster saved
   once in `node_modules/.cache` instead of running initdb for every database,
   and unit files share workers (`isolate: false`; the live suites keep one
   worker per file). `npm test`'s Vitest run went from 32 s to about 9 s, with
   every file passing in shuffled file order.
6. **No SonarCloud, and no Semgrep or jscpd for now.** Semgrep is worth adding
   when a project rule needs a custom check that ESLint cannot express, and
   jscpd when duplication grows; SonarJS's `no-identical-functions` catches
   the worst copies meanwhile.

## Consequences

- A contributor learns which new lines lack tests in the pull request itself,
  from fork or branch, with no account on another service.
- Changed lines in `apps/api` count when the live suites run them, so API
  handlers do not need unit tests that duplicate live tests.
- The `e2e` job waits for `verify`'s coverage report on pull requests (up to
  10 minutes; `verify` takes about 4), so `e2e` no longer passes on its own
  when `verify` fails. It stops waiting as soon as `verify` finishes without
  one, which it does when its tests fail.
- Browser code counts only when unit or component tests run it, because
  Playwright does not collect browser coverage yet.
- Unit tests run once in `verify` instead of twice, and each run is about
  three times faster.
- With shared workers, a test that changes a global, a timer, or a mock must
  restore it, or a later file in the same worker sees the change.
- Function length and parameter counts are left to review: a lint rule cannot
  tell a Nest constructor's injected services from a long parameter list.
