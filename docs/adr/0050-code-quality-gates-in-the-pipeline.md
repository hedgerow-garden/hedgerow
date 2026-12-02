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

SonarQube Cloud (SonarCloud) covers all three, but it needs a `SONAR_TOKEN`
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
4. **No SonarCloud, and no Semgrep for now.** Semgrep is worth adding when a
   project rule needs a custom check that ESLint cannot express.

## Consequences

- A contributor learns which new lines lack tests in the pull request itself,
  from fork or branch, with no account on another service.
- Changed lines in `apps/api` count when the live suites run them, so API
  handlers do not need unit tests that duplicate live tests.
- The `e2e` job waits for `verify`'s coverage report on pull requests (up to
  10 minutes; `verify` takes about 4), so `e2e` no longer passes on its own
  when `verify` fails.
- Browser code counts only when unit or component tests run it, because
  Playwright does not collect browser coverage yet.
- Unit tests run once in `verify` instead of twice, about 50 s shorter.
