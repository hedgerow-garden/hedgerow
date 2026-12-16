# ADR 0057: Data access by area, behind ports

## Status

Accepted (#400). Amends decisions 2 and 5 of ADR 0053.

## Context

`plant-catalog-data` holds the whole database: the connection, the schema,
the migrations, the test database, and 21 repositories for every area.
Gardens, beds, plantings, care, notifications, and the catalog are all in it.
Every domain library imports it, and two problems follow:

- **No boundary.** A domain library names concrete repository classes, for
  example `Pick<PlantingRepository, 'get'>`. It is tied to that class and its
  file. Once the library has the import, it can reach any repository, and
  ADR 0053 could only tag it `scope:shared`. `auth` goes further and queries
  tables itself.
- **One place for everything.** `schema.ts` (775 lines) and
  `planting-repository.ts` (644 lines) grow with every feature. A change to
  any repository invalidates every project that depends on the library.

Some libraries already work the other way. `care-reminders` declares
`ReminderPlantingReader`, the narrow reading it needs, and the API gives it a
repository that fits. Its tests use a plain object.

## Decision

1. **Ports and adapters.** A domain library declares the interfaces (ports)
   it needs, in its own words: the methods it calls, and the record types it
   reads, with only the fields it uses. Repositories are the adapters. The
   API is the composition root: only it creates repositories and passes them
   to services. TypeScript checks that each repository satisfies its port
   where the API wires them together. Domain code imports no repository and
   no database type.
2. **A new layer, `persistence`,** for the database and its repositories.
   `data-access` keeps the outside plant providers (principle III), which the
   catalog pipeline calls through `plant-provider`'s own interface. The order
   becomes `types < util < data-access, persistence < domain`. Once every area
   has moved (decision 7), `domain` may no longer depend on `persistence`.
3. **One database library, `database`** (`scope:shared`, `layer:persistence`).
   It holds the connection, transactions (`transactionOn`), the error helpers,
   the schema, the single migration folder and `migrate` target, and
   `createTestDb()`. The schema is split into one file per area inside it. It
   stays one schema because foreign keys cross areas: a planting names a
   plant, a bed, and a property. Splitting the migrations would make their
   order depend on the libraries.
4. **One repository library per area**, each tagged with its area's scope and
   `layer:persistence`:

   | Library | Scope | Repositories |
   |---------|-------|--------------|
   | `plant-catalog-data` | `plant` | plants, plant sources, favourites, catalog companions, catalog pests, pipeline runs |
   | `gardens-data` | `gardens` | properties, memberships, property backup |
   | `plantings-data` | `plantings` | areas and other shapes on the plan, beds, trays, plantings, year records, soil tests, calendar entries |
   | `care-data` | `care` | care events, pest sightings, notifications, calendar feeds |
   | `account-data` | `shared` | accounts, sessions, and password resets, which `auth` queries itself today |

   `plant-catalog-data` keeps its name. Once the other libraries leave, it
   holds the plant catalog's data and nothing else.
5. **Persistence libraries do not use each other's repositories.** A query
   that joins another area's table reads it through the shared schema. It
   does not create another area's repository. Today `YearRecordRepository`
   creates a `CatalogCompanionRepository`; that changes when plantings move.
6. **Authorization is a shared port.** Every area checks a member's role
   (principle V). `auth` declares one `MembershipReader` port that every area
   uses. A domain library needs a port even for its own area's repositories,
   but it does not add interfaces between its own services, where there is no
   boundary to protect.
7. **In small pull requests, ports first.** The `database` library comes
   first. Then the domain libraries declare their ports, one or two per pull
   request. A lint ratchet in `eslint.config.mjs` lists the domain libraries
   that no longer import persistence, and each pull request adds to it. Only
   once no domain library names a repository do the repositories move into
   their area libraries, `gardens-data`, `plantings-data`, `care-data`, and
   `account-data`. By then only the API imports them, so a move changes
   only the API's imports. Moving a repository first would break every
   domain library of another scope that still names it. Each pull request
   moves every import of what it moved, so no re-export is left behind. The
   last one replaces the ratchet with the layer rule in decision 2.
8. **Repository tests share one test entry point,**
   `@hedgerow/database/testing`. It provides `createTestDb()` and the
   fixtures, and production code never imports it. A test in `database`
   checks that the schema's tables, columns, and foreign keys match what the
   migrations build.

Not chosen:

- A generic `Repository<T>` base class. The repositories share no behaviour
  worth abstracting.
- A schema or database per area. One household's records join across areas,
  and a single PostgreSQL schema is what one self-hosted app needs.
- Tagging the repository libraries `scope:shared` and keeping domain imports
  of concrete classes. That is cheaper, but it leaves no enforceable boundary.

## Consequences

- Lint refuses a domain import of a repository or the database. A new
  feature adds to its own area's ports and its own area's repository
  library.
- Domain tests need only plain objects. Database tests live next to the
  repositories they test.
- A port repeats the shape of the fields it reads. This is deliberate: the
  domain depends on what it uses, not on a table's full row. The API's wiring
  type-checks it against the repository.
- A change to one area's repositories rebuilds and retests that area and the
  API, not every library.
- Moving the migrations folder changes the paths in `Dockerfile.api`,
  `CODEOWNERS`, `.prettierignore`, `knip.json`, the `migrate` scripts, and
  `CONTRIBUTING.md`, all in the `database` pull request.
