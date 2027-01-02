# Hedgerow — Project Principles (Constitution)

## Core Principles

### I. Library-First

Every feature (plant database, planting calendar, garden layout designer,
and similar capabilities) MUST be implemented as a standalone, independently
testable library or module with a clear public interface. Feature code MUST
NOT live only as app-coupled folders without a defined boundary. Libraries
MUST be self-contained, independently testable, and purposeful — not
organizational-only packaging.

**Rationale**: Clear module boundaries enable reuse, independent verification,
and evolution of the offline-capable PWA without tangled app-layer coupling.

### II. Testing Completeness

Tests are REQUIRED for all features. TDD ordering is flexible: tests need
not be written before implementation. No feature is complete without test
coverage. Once UI and backend are functional for a given feature, integration
tests and end-to-end tests (Playwright) are also REQUIRED before that feature
is considered complete.

**Rationale**: Coverage and verification matter more than ceremony; flexible
ordering must not weaken the definition of "done."

### III. External Provider Abstraction

All external plant data providers (e.g. Trefle, Perenual, USDA PLANTS) MUST
be accessed only through an internal abstraction or interface layer. No
feature or library MAY call a specific provider's API directly.

**Rationale**: Keeps providers swappable and avoids vendor lock-in as data
sources change or fail.

### IV. Simplicity (YAGNI)

Avoid speculative abstraction, extra configuration, or generalized frameworks
for needs that do not yet exist. Build the simplest thing that satisfies the
current requirement. Complexity MUST be justified against a concrete requirement.

**Rationale**: Premature generality slows delivery and obscures the domain
in principle VIII. YAGNI is not a ban on later work for seasons, companion
advice, or orchards.

### V. Multi-User Access Control as First-Class Concern

The application MUST support full multi-user access with roles and sharing
(e.g. shared gardens, per-user permissions) from v1. This is NOT a
single-user product and MUST NOT be deferred. The data model and API MUST
treat authorization as a first-class design concern from the start.

**Rationale**: Retrofitting multi-tenant access control is costly and
error-prone; garden sharing is a core product expectation.

### VI. Type Safety & Shared Contracts

TypeScript strict mode is mandatory across backend and frontend: full strict
compiler flags MUST be enabled, and the `any` type is disallowed.
Type-safety violations are build failures, not warnings. Backend and frontend
MUST consume a single shared TypeScript types/interfaces package (published
within the Nx monorepo) for all data contracts crossing the API boundary.
Duplicated type definitions across apps are forbidden.

**Rationale**: Shared contracts keep the REST boundary synchronized; strict
typing catches integration errors at compile time.

### VII. Documented Architecture Decisions

Significant architectural or technical decisions (e.g. choice of ORM, auth
strategy, provider abstraction design) MUST be recorded as Architecture
Decision Records (ADRs) in the repository, capturing context, decision, and
consequences.

**Rationale**: Future contributors need the "why," not only the "what."

### VIII. Product Purpose

The product MUST help a household plan a garden, see it, and maintain it
across years.

- A planting MUST be able to belong to a season. A planting MUST also be able
  to persist across seasons, so a perennial or a tree is not modeled only as
  a one-year annual.
- Companion suggestions (helps, hinders, pollinates) are in scope when a feature
  asks for them. They are advice. They MUST NOT block save unless that feature
  says so. Spacing remains the hard gate.
- Advice is organic first: where it names a product or input (pest control,
  amendments, feeding), the options allowed in organic growing come first
  and are shown by default; conventional ones only on request (ADR 0044).
- A property is the garden record. A vegetable garden, a fruit garden, and a
  greenhouse are typed areas on that same record, not a second product or a
  second database. A vegetable garden holds herbaceous plants, perennials
  such as asparagus and strawberries included; its beds are raised or
  in-ground. A fruit garden holds woody fruit: fruit and nut trees, cane
  fruit, fruit bushes, and woody vines (grape, kiwi), with herbaceous
  underplanting. In it a tree has a bed of its own, which underplanting may
  share; canes, bushes, and vines grow in rows. A greenhouse is named trays.
- Each area type declares which plants it accepts, by growth habit and use
  from the catalog (for example, a vegetable area and a tray do not take
  trees, shrubs, canes, or woody vines). A mismatch is **blocked**, like
  spacing — it is a hard gate, not advice. New area types are added to that
  one list, not by schema changes.
- Principle IV still holds. A fruit-garden canvas, a crop-family taxonomy, or a
  companion graph MUST NOT be built until a feature needs it. Companion
  pairs come from the hedgerow-data dataset (a real source since v0.2.2),
  through the provider abstraction (principle III), each with its evidence
  and where it was shown. A household MAY add its own pairs; its pair wins
  for the same two plants.

**Rationale**: The layout and reminder features left companions and
multi-year plants out of those versions. That exclusion is not permanent.
The planting record has to be able to outlive a single season before an
orchard feature arrives.

## Technology Stack

- **Workspace**: Nx monorepo; TypeScript backend and Angular frontend are
  separate apps/libs in the same workspace.
- **API protocol**: Backend exposes a REST API; Angular frontend consumes it
  as a REST client. GraphQL, tRPC, or other protocols MUST NOT be introduced
  without amending this constitution.
- **Frontend**: Angular standalone components exclusively. NgModules MUST NOT
  be introduced for new features.
- **Persistence**: PostgreSQL. All schema changes MUST be managed through
  migrations — no ad hoc schema edits.
- **Deployment**: Self-hosted (e.g. home lab, Docker), not cloud-provider
  managed PaaS. Infrastructure and deployment configuration (e.g. Docker
  Compose) MUST live in the repository.
- **Client form factor**: Offline-capable Progressive Web App (PWA).
- **Unit testing**: Vitest is the required unit testing framework for both
  backend and frontend.

## Quality & Security Gates

- **Coverage**: Every feature MUST maintain 80% or greater unit test coverage,
  enforced as a hard CI gate. A pull request that drops coverage below 80%
  fails the build and MUST NOT merge.
- **Integration & E2E**: After UI and backend are functional for a feature,
  integration tests and Playwright end-to-end tests are REQUIRED for
  completion.
- **Automated scanning**: CI MUST run on every change: software composition
  analysis (SCA) for vulnerable/outdated dependencies, static application
  security testing (SAST) for code-level vulnerabilities, and secrets scanning
  (e.g. gitleaks). Any high-severity finding blocks merge.
- **Secure coding**: All code MUST follow secure coding practices — input
  validation, least privilege, safe error handling, no hardcoded secrets,
  secure defaults — in addition to automated scanning gates.

## Coding style: simplest thing that works

Lazy means efficient, not careless. The best code is the code never written.
After you understand the problem (read the task and the code it touches,
trace the real flow end to end), stop at the first rung that holds:

1. Does this need to be built at all? (YAGNI)
2. Does it already exist in this codebase? Reuse the helper or pattern.
3. Does the standard library or a native platform feature cover it?
4. Does an already-installed dependency solve it?
5. Can this be one line?
6. Only then: write the minimum code that works.

- Fix the root cause, not the symptom: grep every caller of the function you
  touch and fix the shared function once.
- No abstractions, dependencies, or boilerplate nobody asked for. Deletion
  over addition. Boring over clever. Fewest files possible.
- Shortest working diff wins, but only once you understand the problem. The
  smallest change in the wrong place is a second bug.
- Question complex requests: "Do you actually need X, or does Y cover it?"
- When two approaches are the same size, pick the edge-case-correct one.
- Mark deliberate simplifications that cut a real corner with a known
  ceiling (global lock, O(n²) scan, naive heuristic) with a `ponytail:`
  comment naming the ceiling and the upgrade path.

Never lazy about: understanding the problem, input validation at trust
boundaries, error handling that prevents data loss, security, accessibility,
or anything explicitly requested. Non-trivial logic leaves one runnable check
behind — the smallest test that fails if the logic breaks.

The visual design system (brand, palette, type, components) is in
`docs/design-system.md`.

## Clean code and design

Code is read far more than it is written. The linter enforces what a rule can
decide (`npm run lint`, `npm run knip`); review covers the rest. Where an
existing file breaks a rule below, leave it better than you found it in the
parts you touch; do not rewrite it in an unrelated change.

- **Names.** camelCase for values and functions, PascalCase for types,
  classes, and components, UPPER_CASE for module-level constants (lint). A
  function is named for what it returns or does (`deriveReminders`,
  `placementFits`); a boolean reads as a yes-or-no question (`isIsoDate`,
  `sunDisagrees`). Use the glossary's words, the same word for the same thing
  everywhere, and no abbreviations a newcomer would have to look up.
- **Doc comments.** Every exported function and class in a library has a
  `/** … */` comment (lint): a sentence on what it is for, then TSDoc tags
  for what the signature cannot say (ADR 0054). Use `@param name - …` for
  units, ranges, and what `null` means for that argument; `@returns` for what
  an empty or `null` result means; `@throws` for a domain error; `{@link Name}`
  to point at another export; `@see` for the ADR that decided it; and
  `@deprecated` with what to use instead. A tag that only repeats the type is
  noise: leave it out. In apps, document what is not obvious.
- **Architecture: ports and adapters (hexagonal).** A domain library holds
  an area's rules. It declares the interfaces (ports) it needs, in its own
  words: the methods it calls and the fields it reads. Repositories, plant
  providers, controllers, and the web app's API services are adapters at the
  edges. Only the API, the composition root, creates adapters and passes
  them in. Domain code never imports the database, a repository, Nest, or
  Angular (ADR 0057; lint enforces it). Dependencies point inward, toward
  the domain.
- **Design.** Apply SOLID: one reason to change per module, the narrowest
  interface that works, and dependencies on abstractions the consumer owns.
  Prefer composition over inheritance. Use a well-known pattern (repository,
  adapter, strategy, factory) by its usual name before inventing one, and
  only when a concrete need calls for it (principle IV). When a design choice
  has trade-offs, follow the industry-standard approach unless an ADR says
  why not.
- **Functions.** One job each, at most cognitive complexity 15 (lint). Past
  four parameters (lint), or with two neighbours of the same type that could
  be swapped by mistake, take one options object; a constructor past four
  takes one object of its ports. Domain rules are pure
  functions; reading and writing (repositories, controllers, API services)
  stays at the edges and calls them.
- **Files and modules.** One concept per file; a file past about 500 lines
  usually holds two. Libraries depend only on the layers their Nx tags allow
  (lint). No dead code: knip fails CI on unused files, exports, and
  dependencies.
- **Errors.** Throw a domain error with a message that is safe to show a
  household. Never swallow an error without a comment that says why.
- **Comments** say why, not what. A deliberate shortcut gets a `ponytail:`
  comment (above).

## Tests that are fast and mean something

Coverage says a line ran; a test is only worth its time if it would fail when
that line is wrong. The gates are in "Quality & Security Gates"; where each
kind of test lives is in `CONTRIBUTING.md`.

- **Test behaviour through the public interface,** one behaviour per test,
  named as a sentence a reviewer can check. Do not assert on private helpers
  or on how a result was computed.
- **Use the cheapest test that can fail.** Domain rules get plain unit tests
  with no database, TestBed, or network; invariants get a fast-check property
  test. Use a database, a component, a live API, or a browser only for what
  needs one.
- **Every test sets up what it reads** and passes in any order. Repository
  tests share one database per file (`createTestDb()` in `beforeAll`), so give
  each test its own rows. Unit test files also share workers: restore any
  global, timer, or mock you change (`vi.restoreAllMocks()`,
  `vi.unstubAllGlobals()`, `vi.useRealTimers()`).
- **No fixed sleeps.** Wait for the condition, or use fake timers. A timing
  budget (ADR 0013) takes the best of a few tries, so runner noise cannot fail
  it.
- **Browser and live tests hold on a slow machine.** A test passes as well on a
  loaded laptop as on a fast runner, or it is not done:
  - To see a busy state, hold the request until the test has seen it
    (`holdRequests`), never delay it by a fixed time.
  - Wait for what the page shows once it has finished, not for the network to
    go quiet (`networkidle`) or a count to be zero at one moment.
  - Don't branch on `isVisible()` or `count()`: they read the page once.
    Click what is always there, and assert what must be there.
  - Every network call in a wait loop has its own time limit, and a failure
    says what the server printed.
  - `npm run lint` enforces the Playwright side (eslint-plugin-playwright),
    and CI runs each added or changed browser spec five times before it merges.
    A test that fails once in five gets fixed, not retried; Playwright retries
    stay at 0.
- **Keep the suites fast.** `npm test` runs every unit test in about 10 s, and
  the browser suite takes about 3 minutes. A change that makes either noticeably slower says why
  in its pull request.
- **Changed lines are tested.** CI annotates any changed line no test ran; add
  the test, or say in the pull request why the line cannot be tested.

## Glossary

Use one word per concept, in the UI and in code comments:

- **Property** — a household's garden record (the `gardens` table).
- **Area** — a typed part of a property: vegetable garden, fruit garden, or
  greenhouse.
- **Bed** — a plot inside an area, raised or in-ground. In a fruit garden a
  tree has a bed of its own, and canes, bushes, and vines grow in a **fruit
  row**.
- **Tray** — a named seed-starting tray in a greenhouse. Nothing else is a tray.
- **Walkway** — a shape on the plan that holds no plants: a path, patio, or
  shed. It is not an area. Two older names stay because renaming them would
  break something: the `garden_non_planting_areas` table, and the layout's
  `areas` field, which saved offline drafts and older clients use.
- **Planting** — one plant grown in a property, for a season or across seasons.
- **Direct seed** — a planting sown where it grows.
- **Transplant** — a planting started elsewhere and moved into a bed.
  **Waiting transplants** are ones not yet in a bed.
- **Plants in beds** — plantings placed on the plan (not "placements").

## Working in this repo

- Plan a change in the pull request description: problem, approach, and how
  it is tested. Record lasting decisions as an ADR in `docs/adr/`.
- The roadmap is the [Hedgerow roadmap](https://github.com/orgs/hedgerow-garden/projects/1) project: issues in this
  repository and hedgerow-data, each with a horizon (Now, Next, Later). Work
  on what is in Now first (ADR 0049).
- Every change households or operators would notice adds a line to
  `CHANGELOG.md` under **Unreleased**, in its section; releases are cut from
  it (`CONTRIBUTING.md`, "Releasing").
- `npm test` runs every unit test and the coverage gate; `npm run e2e` runs
  Playwright against a seeded stack. See `README.md` for setup.
- While working, watch for performance gains, missing features, and pipeline
  or CI improvements outside the task at hand. Do not build them in the same
  change (principle IV). Open an issue for each right away, in the repository
  whose code would change (hedgerow-data for data): type Feature or Task, the
  `needs triage` label and its `area:` labels, saying what, why, rough size (S
  under a day, M a few days, L longer), and the pull request it was noticed
  in, and add it to the project (`gh project item-add 1 --owner
  hedgerow-garden --url <issue>`). List them in the pull request description
  under "Noticed", linking each issue. Bugs go in issues too, as
  `CONTRIBUTING.md` says.
- Any workaround used to get a test to run, locally or in CI, gets an issue
  (type Bug, labels `bug`, `test-workaround`, and `needs triage`), as
  `CONTRIBUTING.md` says.

## Governance

These principles supersede conflicting local practices. Change them with a
pull request that edits this file and says why. When a change is
architectural, add an ADR. Pull requests and reviews check new work against
these principles; a deliberate exception is stated in the PR description.
