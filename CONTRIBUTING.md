# Contributing to Hedgerow

Thanks for helping. This guide covers running the app from source, the tests,
and how changes get in. To *run* Hedgerow rather than work on it, see the
[README](README.md) and [docs/deploy.md](docs/deploy.md).

Plant data (sowing windows, spacing, families, companions) lives in its own
CC0 repository, [hedgerow-data](https://github.com/hedgerow-garden/hedgerow-data).
Corrections and new crops go there, and need no TypeScript.

## Before you start

- Read [AGENTS.md](AGENTS.md): the project's principles (library-first,
  tests required, strict types, multi-user from the start) and coding style.
  Coding agents read it too.
- Lasting design decisions are recorded as ADRs in [docs/adr](docs/adr).
  Add one when a change is architectural.
- The [Hedgerow roadmap](https://github.com/orgs/hedgerow-garden/projects/1) shows planned work across this
  repository and hedgerow-data, as issues with a horizon: Now, Next, or
  Later. Issues labelled
  [`good first issue`](https://github.com/hedgerow-garden/hedgerow/labels/good%20first%20issue)
  and [`help wanted`](https://github.com/hedgerow-garden/hedgerow/labels/help%20wanted)
  are good places to start. For anything large, comment on its issue (or open
  one) first so we can agree on the approach.
- Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Development setup

You need Node.js **24.15** (see `.nvmrc`), npm, and Docker (for Postgres).
Nx is a local dev dependency: use `npx nx …` or the `npm run` scripts, not a
global `nx`.

The inner loop runs Postgres in Docker and the API and web app on your machine:

```bash
npm install
cp .env.example .env
docker compose up -d postgres
npm run api:sync-plants     # migrate, seed demo users, import the bundled plant catalog
npm run api:serve           # terminal 1: API on http://localhost:3000
npm run web:serve           # terminal 2: web on http://localhost:4200 (proxies /api)
```

With `SEED_DEMO_USERS=true` (the `.env.example` default) you can sign in as
`gardener@example.com` / `password123`, or `admin@example.com` / `password123`
for the admin pages.

Under `npm run api:serve` the API describes its routes at
http://localhost:3000/api/docs (Swagger UI), with the spec at
`/api/openapi.json` for an IDE or REST client. Anywhere else it serves them
only with `API_DOCS=true`. Sign in with `POST /api/auth/login` there first;
the session cookie covers the rest. A route's body and answer come from zod
schemas in `shared-types`
([ADR 0059](docs/adr/0059-openapi-from-zod-schemas.md)).

Migrations run automatically through `npm run api:sync-plants` and on every API
container start. They are tracked, so each one runs once per database. To add
one, change the area's file in `libs/database/src/lib/schema/` and run
`npm run migrate:generate -- --name <what_it_does>` (for example
`--name plant_retirement`); add any CHECK constraints to the generated SQL by
hand (the schema declares only a few). Never edit a migration that has
shipped in a release, including `0000_baseline.sql`
([ADR 0018](docs/adr/0018-baseline-migration.md)).

To run the same containers people install, use
`docker compose --profile app up -d --build` (see the README).

## Tests

CI runs exactly these; run them before opening a pull request.

```bash
npm test              # every Nx test target, then the Vitest coverage gate (≥80%)
npm run e2e           # Postgres, seed, API + production web build, live HTTP + Playwright
npm run test:all      # both
npm run e2e:stack     # Postgres, seed, API + production web, left running (Ctrl-C stops)
npm run e2e:only      # Playwright only, against a running stack (e.g. from e2e:stack)
npm run screenshots   # the website's screenshots, against a running stack (into apps/web-e2e/screenshots/out/)
npx nx affected -t test   # faster local pass over what you changed
npm run format        # format with Prettier (CI runs npm run format:check)
npm run typecheck     # type-check API, libraries, and every spec (builds skip specs)
```

The one-time Prettier reformat is listed in `.git-blame-ignore-revs`; run
`git config blame.ignoreRevsFile .git-blame-ignore-revs` once so local
`git blame` skips it (GitHub does this automatically).

`npm run e2e` uses its own database, `open_garden_e2e` (created if missing), so
test data never lands in your app database. Set `DATABASE_URL` to override. It
starts Docker if needed (Docker Desktop on macOS) and stops the API and web
processes when it finishes.

**Running the browser tests while you work.** Start the stack once with
`npm run e2e:stack` and leave it running, then run specs against it with
`npm run e2e:only -- apps/web-e2e/src/<name>.spec.ts`. Both scripts stop with a
message if port 3000 or 4200 is already taken, usually by a server from an
earlier run that is still going. Stop that server first, so you never test an
old build. To use a Chromium already on your machine instead of Playwright's
download, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its path.

**Coverage.** `npm test` runs every unit test once and checks three numbers:

- The **80% gate** on the domain libraries (`vitest.config.mts`).
- The **per-area ratchet**: every app and lib has a
  floor in [`scripts/ci/coverage-floors.json`](scripts/ci/coverage-floors.json),
  and CI fails if an area's unit coverage drops below it. A local run allows
  one point under the floor, since Angular's coverage reads a little lower on
  some machines. When an area rises
  two points above its floor, the run says so; raise it in the same pull request
  (`node scripts/ci/coverage-summary.js --write scripts/ci/coverage-floors.json`);
  lower one only on purpose, and say why.
- The **changed-lines gate** (CI's `e2e` job, on pull requests): at least 80% of
  the executable lines a pull request adds or changes must run in a unit,
  component, or live test. Untested ones are annotated on the diff and listed
  in the job summary. Check locally with
  `node scripts/ci/coverage-summary.js --diff origin/main` after `npm test`
  (unit and component tests only, so code the live suites cover may show as
  missed).

`E2E_COVERAGE=1 npm run e2e` also records which API code the live HTTP and
Playwright suites run, and which web app code Playwright runs in Chromium; CI
reports *unit* and *unit + live* coverage per area in the `e2e` job summary.
A Playwright page is measured when it comes from the `page` fixture of `test`
in `apps/web-e2e/src/browser-coverage.ts`, or from the helpers in `session.ts`.

Expectations for new code (from [AGENTS.md](AGENTS.md)):

- Unit tests for domain logic; keep coverage at or above the gate.
- Repository (SQL) changes get a `*.db.spec.ts` next to the repository. Use
  `createTestDb()` from `@hedgerow/database/testing`: an
  in-process PostgreSQL (PGlite) with every migration applied, no Docker.
  A spec builds only its own area's repositories; rows from other areas come
  from the same module's fixtures (`insertProperty`, `insertBed`,
  `insertPlanting`, `insertMembership`, `insertPlant`) or a direct insert.
- Logic with a clear invariant (geometry, dates, ranges) gets a
  `*.property.spec.ts` with [fast-check](https://fast-check.dev/).
- Angular components and anything that needs Angular's injector get a
  `*.component.spec.ts` next to the file. These run under Angular's own Vitest
  runner in a simulated browser, with `TestBed` and `HttpTestingController`;
  see `libs/web/account/feature/src/lib/login.page.component.spec.ts`. Each
  web library with such specs runs its own (`npx nx test web-shared-ui`, …),
  with `settled` from `@hedgerow/web-shared-ui/testing`. Plain functions keep
  ordinary `*.spec.ts` files, which the root Vitest run finds.
- Once a feature has UI and API, add live HTTP (`apps/api-e2e`) and Playwright
  (`apps/web-e2e`) tests. See [apps/web-e2e/CONVENTION.md](apps/web-e2e/CONVENTION.md).
- Prefer role-based Playwright locators, and never fixed sleeps.

**Bugs and flaky tests found along the way.** A bug you find while working on
something else gets a GitHub issue (type Bug, labels `bug` and `needs triage`), even when you fix it in the
same pull request, so the list of known problems lives in one place; a fix in
the pull request closes the issue with `Fixes #n`. A test that passes and
fails on the same code also gets the `flaky-test` label: say how often it
failed (`--repeat-each`), and whether it also fails on `main`. Never skip or
retry a flaky test to get green; fix the cause.

**Workarounds in tests.** When you work around a problem to make a test run
(a different action than a person would take, a local-only config, a step done
by hand), open an issue for the real problem with the labels `bug` and
`test-workaround`; the label is the list of open workarounds. A workaround
never goes into the repository without its issue.

## Useful commands

```bash
npx nx show projects
npx nx graph
npx nx test plant-catalog
npx nx test web                 # Angular component tests
npm run lint                    # every project; a warning fails, as in CI
npm run migrate                 # apply migrations with drizzle-kit
npm run api:sync-plants         # migrate, seed, and import the bundled plant catalog
```

The plant catalog is the hedgerow-data release in
`libs/plant-provider/catalog/`, pinned by SHA-256 in
`libs/plant-provider/src/lib/dataset-release-provider.ts`. The daily Dataset
compatibility workflow imports the latest release and, when it is newer, opens
a pull request that bundles it: both files (the JSON and its `.sigstore.json`),
checked with `gh attestation verify`, and `BUNDLED_CATALOG`, plus the
release's crop icons (`open-garden-icons-<version>.zip`, checked against its
`.sha256`) in `apps/web/src/assets/crops` and `CROP_ICONS` (`libs/web/shared/ui`). Run it from the
Actions tab to open that pull request at once. On that pull request, add the
changelog line, which starts CI, and update the e2e specs if crops they use
changed. The import also runs from
the admin page (`/admin/pipeline`) or `POST /api/admin/pipeline/runs`. See
[docs/catalog-pipeline-checks.md](docs/catalog-pipeline-checks.md) and
[ADR 0020](docs/adr/0020-dataset-as-the-catalog.md).

## Continuous integration

GitHub Actions runs on every pull request and on pushes to `main`. Each check below must pass before a pull request merges; CodeQL's
through the ruleset's code-scanning rule, the rest as required checks.

| Check | What it does |
|---|---|
| `changelog` | Whether the change needs a line in CHANGELOG.md, worked out from its files (see [Releasing](#releasing)), and that the file is well formed |
| `verify` | Prettier check, affected ESLint (typescript-eslint strict, SonarJS, naming, and library doc-comment rules; warnings fail), knip (unused files, exports, and dependencies), the Vitest coverage gate and per-area coverage ratchet from one unit run, the dependency-license check, and affected builds |
| `sca` | `npm audit` (high+), compared with the base so only new findings fail; the OSV-Scanner workflow checks the dependencies too |
| `secrets` | Gitleaks |
| `workflows` | actionlint and zizmor on the GitHub Actions workflows |
| `Analyze (javascript-typescript)`, `Analyze (actions)` | CodeQL (default and security-extended queries) on the code and on the workflows (`codeql.yml`, a workflow rather than the organization's default setup, which never ran for pull requests from forks). The main ruleset blocks a merge on a high or critical security alert, or an error |
| `images (api)`, `images (web)` | hadolint, image build, and Trivy image scan (fixable HIGH/CRITICAL fail, except time-limited entries in `.trivyignore`, ADR 0041; Trivy is installed at a pinned version and checked against its SHA-256, `.github/actions/setup-trivy`); skipped for documentation-only changes |
| `e2e` | Live HTTP, then Playwright (4 workers, no retries; the 2 s load specs run after the rest, one at a time) against a seeded API (run from the same bundle the Docker image ships) and web app; reports unit + live coverage; on a pull request, fails if under 80% of the changed lines ran in a test |

The `e2e` job passes without running browsers when a pull request only changes
documentation, editor or formatter config, the lockfile, development
dependencies, or workflow pins (`scripts/ci/e2e-needed.js`). A failed run
uploads the Playwright report and traces.

Outside pull requests, [Scorecard](.github/workflows/scorecard.yml) checks supply-chain practices on every push to `main` and weekly, [Image scan](.github/workflows/image-scan.yml) scans the published images and the images built from `main` every day, keeps one `security` issue up to date with what it finds and which allowed base image would fix it ([ADR 0041](docs/adr/0041-base-image-vulnerabilities.md)), and [Dataset compatibility](.github/workflows/dataset-compat.yml) imports the latest hedgerow-data release every day, so a release this app cannot read is caught before anyone upgrades to it, and opens a pull request that bundles a newer one.

Actions are pinned by commit SHA. Dependabot opens weekly updates for npm,
GitHub Actions, and the Docker images; patch and minor updates merge on their
own once checks pass, and majors wait for review.

## Releasing

Releases use [semantic versioning](https://semver.org/) (`v0.2.0`). While the
project is pre-1.0, releases are normal (not pre-release) GitHub Releases: the
0.x number is what says "early".

**When:** a minor release (`0.3.0`) once the pull requests for a piece of
roadmap work are merged, and a patch release (`0.3.1`) for a fix that should not wait. A minor
release may include breaking changes; say so in its Summary. Use a release
candidate (`0.4.0-rc.1`, marked pre-release) only to try a release first; it
does not move the `latest` image tag or the README install link.

**What goes in a release:** the next two minor releases each have a
[milestone](https://github.com/hedgerow-garden/hedgerow/milestones) holding
the issues they ship, CI and tooling work included. On the
[roadmap](https://github.com/orgs/hedgerow-garden/projects/1) the next
release (for example `0.6.0`) is in Now, the one after (`0.7.0`) in Next, and
everything else waits in Later. When a release is cut, close its milestone, move the
next one's issues to Now, and open the one after, filled from Later.

Only the app has milestones; hedgerow-data releases whenever a batch is
ready. A data issue the app depends on joins an app release as a sub-issue
of an app issue in its milestone:

- under the feature that reads it, when the app needs new code for it
  (ADR 0049);
- under the release's "Ship hedgerow-data X in the app" issue, when it
  changes only what the catalog holds (crops, varieties, pests, values).

Data work households never see, such as its pipeline and checks, stays out
of app milestones. The
[v1.0 milestone](https://github.com/hedgerow-garden/hedgerow/milestone/1) holds
only work that blocks 1.0; its criteria are in
[#361](https://github.com/hedgerow-garden/hedgerow/issues/361).

Use a pre-release when the release itself needs real-world testing before it is
promoted: a migration, a multi-image deployment, a breaking change, or an
operator rollout that would benefit from a limited trial. Pre-releases are
not the usual way to publish ordinary planned releases. The first candidate
normally increments the patch/minor/major number and ends in `.rc.1`, then
`.rc.2` for another candidate. The suffix is what makes it a pre-release:
Prepare release and Release both read it from the version, so a candidate
gets only its exact image tag and never moves `latest`.

An existing pre-release does not block a later stable release with a different
version. For example, `v0.4.0-rc.1` may exist while `v0.4.0` is prepared.
Before promoting the final stable release:

- merge the pre-release preparation PR and run the Release workflow as a
  pre-release;
- test the candidate images and compose file;
- combine or update the changelog entry so the stable release notes include
  the changes in the tested candidate and any final corrections; and
- run **Prepare release** with `0.4.0`, merge its PR, then run **Release**
  with `0.4.0`.

The stable Release workflow creates its own `v0.4.0` tag and moves the
standard `0.4.0`, `0.4`, `0`, and `latest` tags. It does not delete or rewrite
the existing `v0.4.0-rc.1` release. If a later pre-release and stable release
share the same semantic version core, keep the changelog entries distinct and
do not publish the stable version twice.

**Release notes** come from [CHANGELOG.md](CHANGELOG.md), in the layout of
The Good Docs Project's release notes template: the GitHub Release is titled
with the version (`v0.2.0`), and the notes start with the Summary, then New
features, Improvements, Bug fixes, Documentation, Security, Known issues,
and Deprecated features (each says "None" when empty).

- A pull request that households or operators could notice adds a line
  under **Unreleased**, in the section it belongs to, in plain words for
  households first. The `changelog` CI job works out from the changed files
  whether one is needed (`scripts/ci/changelog-needed.js`), so you never need
  a label:
  - **No line needed** when every change is to CI and workflows
    (`.github/`, `scripts/ci/`), tests (`*.spec.ts`, `apps/*-e2e/`),
    contributor docs (CONTRIBUTING, AGENTS, ADRs, the design system), editor
    and lint config, or only the `scripts` and `devDependencies` of
    `package.json`.
  - **A line needed** for anything else: app code, production dependencies,
    the Dockerfiles and Compose files, migrations, and the README and
    `docs/deploy.md`, which operators read.
  - If the check asks for a line you think households and operators would
    not notice, say so in the pull request; a maintainer adds the
    `skip-changelog` label, which overrides it and re-runs the check.
    Dependabot's updates are exempt.
- **Security** names every publicly known vulnerability in Hedgerow's own
  code, with its CVE or GitHub security advisory id, that the release fixes.
  Dependency vulnerabilities are not listed (Dependabot and the weekly
  OSV-Scanner scan track them). The Release workflow refuses to publish if a
  published advisory for this repository lists the version as patched but
  its id is not in the section.
- To correct notes after a release, edit the version's entry and paste the
  output of `node scripts/ci/release-notes.js notes 0.2.0` into the GitHub
  Release.

**Steps:**

1. Run **Actions → Prepare release** on `main` with the version (`0.2.0`).
   It cuts **Unreleased** into `## v0.2.0 (date)` and opens a release
   preparation pull request. The existing manual command remains available
   for correcting or preparing an entry locally:

   ```bash
   node scripts/ci/release-notes.js cut 0.2.0 "$(date +%F)"
   ```

   In the pull request, write the Summary and check the entry reads well.
   The workflow opens the pull request with its own token, so GitHub starts
   no CI on it until someone pushes: pushing the Summary starts it. Its
   `changelog` check fails while the Summary is empty. Merge it once the
   required checks pass. The Prepare release workflow also refuses an
   existing tag, release, or changelog entry, and prepares one version at a
   time.

   To let the workflow create the pull request without a separate token,
   repository administrators must enable **Settings → Actions → General →
   Workflow permissions → Allow GitHub Actions to create and approve pull
   requests**. This is a repository policy, not a credential; a personal
   access token is not required.
2. Make sure `main` is green, then run **Actions → Release → Run workflow**
   on `main` with the version (`0.2.0`). The
   [Release workflow](.github/workflows/release.yml):
   - writes the notes from the entry and checks the security advisories
   - creates a draft GitHub Release with them
   - builds `api` and `web` for `linux/amd64` and `linux/arm64`, pushes them
     to `ghcr.io/hedgerow-garden/hedgerow-{api,web}` tagged `0.2.0`, `0.2`, `0`,
     and `latest`, with an SBOM and build provenance, records an attestation,
     and scans them with Trivy
   - attaches `compose.yaml` (from `deploy/compose.yaml`, version pinned),
     which the README install downloads
   - publishes the release, which creates the `v0.2.0` tag

   If a step fails, the draft stays unpublished: fix the cause, delete the
   draft, and run the workflow again.

The first time, check that both packages under the repository's **Packages**
are **public** (Package settings → Change visibility), or installs cannot pull
them.

## Translations

Hedgerow is written in US English and shows English to everyone, whatever
the browser's language ([ADR 0029](docs/adr/0029-english-only-translations-by-contribution.md)).
Other languages come from people who speak them. If you would like to add
one, open an issue first so we can agree on the approach.

- **Dates and month names** already go through one setting, `APP_LOCALE` in
  `libs/web/shared/ui/src/lib/dates.ts`, and the helpers `formatDay`,
  `formatMonthDay`, and `formatMonthName`. Use them for any new date; never
  format one by hand or with the browser's locale.
- **Interface text** is not marked for translation yet. The first translation
  sets up Angular's built-in i18n (`@angular/localize`): mark the text in the
  templates, extract `messages.xlf`, add `messages.<locale>.xlf`, and build
  one app per language. Text the API writes (Today task titles, reminder
  emails) then follows the request's language.
- **Crop names** come from the dataset: add `names.<locale>` to a crop in
  [hedgerow-data](https://github.com/hedgerow-garden/hedgerow-data).
- New user-facing text should be plain, short sentences, so it translates
  well.

## Pull requests

**Your first pull request, step by step:**

1. **Pick an issue.** Look for
   [`good first issue`](https://github.com/hedgerow-garden/hedgerow/labels/good%20first%20issue)
   or [`help wanted`](https://github.com/hedgerow-garden/hedgerow/labels/help%20wanted),
   or the [roadmap](https://github.com/orgs/hedgerow-garden/projects/1).
   Comment on it to say you're taking it, so two people don't do the same
   work. For something with no issue, open one first unless it's small.
2. **Fork the repository**, and branch from `main` in your fork. Keep a
   pull request to one change.
3. **Make the change, with tests** (see [Tests](#tests)), and run
   `npm test` and `npm run format:check` before you push.
4. **Open the pull request** against `main`. Fill in the template: the
   problem, the approach, and how you tested it, with `Fixes #n` for its
   issue. Note any deliberate exception to [AGENTS.md](AGENTS.md).
5. **Wait for approval to run CI.** For a first contribution, GitHub holds the
   checks until a maintainer approves them; after your first merged pull
   request, they run on their own.
6. **Read the checks** (see [Continuous integration](#continuous-integration)).
   If one fails because of your change, push a fix to the same branch. If it
   fails for a reason that isn't yours, say so in a comment; a maintainer will
   look. You never need to add labels: the `changelog` check works out
   whether your change needs a CHANGELOG line, and tells you if it does.
7. **Review.** A maintainer reviews, usually within a few days, and may ask
   for changes or make small ones on your branch (leave "Allow edits by
   maintainers" ticked).
8. **Merge.** A maintainer merges it once every check passes. You don't need
   to click "Update branch" when `main` moves on, unless a maintainer asks.

By contributing, you agree your contribution is licensed under the project's
license, [AGPL-3.0-or-later](LICENSE).

## Reviewing a contribution

For maintainers. Most of the guarding is automatic, so review is for what a
check can't judge.

**Already enforced:**
- A first contribution's CI waits until a maintainer approves it.
- Pull request CI has no secrets and a read-only token, so even approved code
  can't push, publish, or read credentials.
- Nothing reaches `main` but through a pull request whose required checks
  passed. (There is no merge queue since #435: re-testing on the latest
  `main` caught little here, and entries added by a workflow never started
  their checks.)
- `dependencies` fails on a new package with a known high or critical
  vulnerability or a malware advisory, lists every package added, and keeps
  every package on the npm registry with a sha512 hash.
- [CODEOWNERS](.github/CODEOWNERS) asks for review on the files that run in CI
  or change what operators run.

**Before approving a first contribution's CI**, read the diff, and look hard
at anything under `.github/` or `scripts/`, `package.json` scripts, and the
Dockerfiles: that is code CI runs.

**Before merging:**
- Read every changed file, including collapsed ones. GitHub warns about
  hidden or bidirectional Unicode; take the warning seriously.
- For a new dependency, open the `dependencies` summary: is the package
  well known and maintained, and is it needed at all (AGENTS.md, "simplest
  thing that works")?
- A change to authorization, sessions, migrations, the catalog's signature
  check, or the web server's headers gets a slower read, and a test that
  would fail if it were wrong.
- Advice that names a product or a rate (pests, soil) should come from its
  cited source, organic first (ADR 0044).
- Check the design against AGENTS.md, "Clean code and design". Domain
  code declares ports and gets adapters from the API (ADR 0057). Each module
  has one reason to change. A new abstraction answers a need the change
  actually has. Lint catches a forbidden import, but not a port shaped like
  a whole table, or a service that does two areas' work.

**Don't run a contribution on your own machine before reading it.** `npm ci`
runs install scripts, and the e2e stack builds images; CI has no secrets, your
machine does.

## Project layout

| Path | Nx project | Tags |
|------|------------|------|
| `apps/api` | `api` | type:app, scope:api |
| `apps/web` | `web` | type:app, scope:web (the shell: root component, routes, bootstrap; ADR 0058) |
| `apps/api-e2e` | `api-e2e` | type:e2e, scope:api |
| `apps/web-e2e` | `web-e2e` | type:e2e, scope:web |
| `libs/shared-types` | `shared-types` | scope:shared, layer:types |
| `libs/units` | `units` | scope:shared, layer:util (lengths, temperatures, weights in the member's units) |
| `libs/web/shared/ui` | `web-shared-ui` | scope:web, layer:ui, platform:browser (notices, dates, empty states, plant icons, the season picker; `/testing` has `settled`; ADR 0058) |
| `libs/web/shared/data-access` | `web-shared-data-access` | scope:web, layer:data-access, platform:browser (the session and units, the route guards, the device store, error messages; ADR 0058) |
| `libs/web/shared/util` | `web-shared-util` | scope:web, layer:util, platform:browser (`localIso`, `SOURCE_CODE_URL`; ADR 0058) |
| `libs/web/gardens/data-access` | `web-gardens-data-access` | scope:web, layer:data-access, platform:browser (the properties API and its cache; ADR 0058) |
| `libs/web/plantings/data-access` | `web-plantings-data-access` | scope:web, layer:data-access, platform:browser (the plantings API, offline queue, plantings and layout caches; `/testing` has `planting`; ADR 0058) |
| `libs/web/planner/data-access` | `web-planner-data-access` | scope:web, layer:data-access, platform:browser (the layout API, planner draft and save, unsaved-layout guard; ADR 0058) |
| `libs/web/calendar/data-access` | `web-calendar-data-access` | scope:web, layer:data-access, platform:browser (the calendar API and its cache; ADR 0058) |
| `libs/web/care/data-access` | `web-care-data-access` | scope:web, layer:data-access, platform:browser (the reminders and pest sightings APIs, reminders cache and offline queue; ADR 0058) |
| `libs/web/catalog/data-access` | `web-catalog-data-access` | scope:web, layer:data-access, platform:browser (the plants and favorites APIs, catalog cache; ADR 0058) |
| `libs/web/catalog/feature` | `web-catalog-feature` | scope:web, layer:feature, platform:browser (the plant list, plant detail with its sowing timeline, and favorites pages; ADR 0058) |
| `libs/web/catalog/feature-plant-picker` | `web-catalog-feature-plant-picker` | scope:web, layer:feature, platform:browser (the plant picker other areas use; ADR 0058) |
| `libs/web/catalog/ui` | `web-catalog-ui` | scope:web, layer:ui, platform:browser (pest guidance; ADR 0058) |
| `libs/web/account/feature` | `web-account-feature` | scope:web, layer:feature, platform:browser (the sign-in, password reset, and account pages; ADR 0058) |
| `libs/web/admin/feature` | `web-admin-feature` | scope:web, layer:feature, platform:browser (the pipeline page; ADR 0058) |
| `libs/web/admin/data-access` | `web-admin-data-access` | scope:web, layer:data-access, platform:browser (the pipeline API; ADR 0058) |
| `libs/web/today/feature` | `web-today-feature` | scope:web, layer:feature, platform:browser (the today page and reminder settings; ADR 0058) |
| `libs/web/today/data-access` | `web-today-data-access` | scope:web, layer:data-access, platform:browser (the notifications API; ADR 0058) |
| `libs/web/today/util` | `web-today-util` | scope:web, layer:util, platform:browser (grouping today's tasks; ADR 0058) |
| `libs/web/gardens/feature` | `web-gardens-feature` | scope:web, layer:feature, platform:browser (the property list, detail, and welcome pages, with members, season, calendar link, backup, and danger sections; ADR 0058) |
| `libs/web/gardens/util` | `web-gardens-util` | scope:web, layer:util, platform:browser (starter crops; ADR 0058) |
| `libs/web/calendar/feature` | `web-calendar-feature` | scope:web, layer:feature, platform:browser (the calendar page; ADR 0058) |
| `libs/web/care/feature` | `web-care-feature` | scope:web, layer:feature, platform:browser (the reminders page; ADR 0058) |
| `libs/web/care/feature-pest-sightings` | `web-care-feature-pest-sightings` | scope:web, layer:feature, platform:browser (the pest sightings panel and form the bed page uses; ADR 0058) |
| `libs/web/care/util` | `web-care-util` | scope:web, layer:util, platform:browser (the water note; ADR 0058) |
| `libs/web/planner/feature` | `web-planner-feature` | scope:web, layer:feature, platform:browser (the layout and bed pages, the plan canvas, and their forms, inspector, and lists; ADR 0058) |
| `libs/web/planner/ui` | `web-planner-ui` | scope:web, layer:ui, platform:browser (the area and soil test panels, the bed plantings list, the planting tray; ADR 0058) |
| `libs/web/plantings/feature` | `web-plantings-feature` | scope:web, layer:feature, platform:browser (the plantings, transplants, and harvests pages, and the planting editor; ADR 0058) |
| `libs/web/plantings/util` | `web-plantings-util` | scope:web, layer:util, platform:browser (harvest amounts; ADR 0058) |
| `libs/database` | `database` | scope:shared, layer:persistence (connection, schema, migrations, test database; ADR 0057) |
| `libs/plant-catalog-data` | `plant-catalog-data` | scope:plant, layer:persistence (plants, plant sources, favourites, catalog companions and pests, pipeline runs; ADR 0057) |
| `libs/account-data` | `account-data` | scope:shared, layer:persistence (accounts, sessions, password resets; ADR 0057) |
| `libs/gardens-data` | `gardens-data` | scope:gardens, layer:persistence (properties, memberships, backups; ADR 0057) |
| `libs/plantings-data` | `plantings-data` | scope:plantings, layer:persistence (plantings, beds, areas, trays, the calendar, soil tests, seasons; ADR 0057) |
| `libs/care-data` | `care-data` | scope:care, layer:persistence (care events, pest sightings, notifications, calendar feeds; ADR 0057) |
| `libs/auth` | `auth` | scope:shared, layer:domain (accounts and sessions, behind ports) |
| `libs/plant-provider` | `plant-provider` | scope:plant, layer:data-access |
| `libs/plant-catalog` | `plant-catalog` | scope:plant, layer:domain |
| `libs/plant-favorites` | `plant-favorites` | scope:plant, layer:domain |
| `libs/catalog-pipeline` | `catalog-pipeline` | scope:pipeline, layer:domain |
| `libs/gardens` | `gardens` | scope:gardens, layer:domain |
| `libs/garden-place` | `garden-place` | scope:gardens, layer:domain (place lookup, climate, maps) |
| `libs/planting-calendar` | `planting-calendar` | scope:calendar, layer:domain |
| `libs/seasonal-plantings` | `seasonal-plantings` | scope:plantings, layer:domain |
| `libs/garden-layout` | `garden-layout` | scope:layout, layer:domain |
| `libs/care-reminders` | `care-reminders` | scope:care, layer:domain |
| `libs/pest-sightings` | `pest-sightings` | scope:care, layer:domain |
| `libs/reminder-delivery` | `reminder-delivery` | scope:care, layer:domain |

Every library is also `type:lib`. Which tags may use which is in
[ADR 0053](docs/adr/0053-module-boundaries.md),
[ADR 0057](docs/adr/0057-data-access-by-area.md), and
[ADR 0058](docs/adr/0058-web-libraries-by-area.md), and enforced by lint; a new
library takes a scope and a layer from there. Libraries that run only on the
server (`database`, the `*-data` libraries, `plant-provider`,
`catalog-pipeline`) are also `platform:node`, and no
`platform:browser` project may depend on one. Web code goes in
`libs/web/<area>/<kind>` (`feature`, `ui`, `data-access`, or `util`; ADR 0058). A feature component other areas use gets its own
`libs/web/<area>/feature-<name>`, since routes lazy-load the area's
`feature` library and lint forbids a static import of it. Each has a `package.json` holding only
`"sideEffects": false`, so a shell import from a library's barrel brings in
only what it names, not the whole library, and the initial bundle stays in its
budget. `npx nx graph` draws the
libraries and what each uses, with these tags.

**Your editor.** The workspace recommends VS Code extensions
(`.vscode/extensions.json`), which it offers when you open the folder:

- Nx Console, to run targets and see the graph;
- the Angular Language Service, which type-checks templates and jumps from a
  template to its component;
- ESLint and Prettier, which show the same problems CI fails on;
- EditorConfig;
- the Vitest and Playwright test explorers, to run one test from the editor.
