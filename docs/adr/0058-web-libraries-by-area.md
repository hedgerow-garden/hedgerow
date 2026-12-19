# ADR 0058: Web libraries by area and kind

## Status

Accepted (#401). Amends decisions 2 and 6 of ADR 0053.

## Context

`apps/web/src/app` holds every feature of the web app: about 14,500 lines in
seven folders, 11,400 of them in `gardens/`. The only web library is the small
`web-ui`. Principle I says a feature is a library with a public interface, not
an app folder, and the cost shows in the planner:

- `garden-plan-canvas.ts` is 1,117 lines, `garden-layout.page.ts` 972, and
  `garden-bed-view.page.ts` 734.
- Any change rebuilds and retests the whole app, and the boundary rules see
  one project, so nothing stops the planner from reaching into reminders.

The API side was split by area in ADR 0057. The web app talks to the same
areas through its API services, its caches, and its offline queues.

## Decision

1. **Libraries by area and kind,** the pattern Nx recommends. Each web area
   has up to four libraries, one per kind, created only when the area has
   code of that kind:
   - `feature`: routed pages, and components that inject a data-access
     service or the router (they load, save, or navigate);
   - `ui`: presentational components that take inputs and emit outputs, and
     services that only the screen uses, such as notices; nothing here
     reaches the API;
   - `data-access`: API services, caches, offline queues, and the session;
   - `util`: pure functions with no Angular.

   A library lives in `libs/web/<area>/<kind>`. Its Nx project is
   `web-<area>-<kind>`, and its import path is `@hedgerow/web-<area>-<kind>`.

   A feature component that another area uses, such as the plant picker, gets
   a feature library of its own: `libs/web/<area>/feature-<name>`, project
   `web-<area>-feature-<name>`. The routes lazy-load the area's `feature`
   library, and Nx's boundary rule forbids a static import of a library that
   is lazy-loaded, because the import would pull it into the eager bundle. This
   is the split Nx documents for reused features. It is amended here because
   catalog, the first feature area to move, needed it.
2. **Areas.**

   | Area | From `apps/web/src/app` |
   |------|-------------------------|
   | `shared` | `ui/`, the session and units from `auth/`, the route guards, `device-data`, `settled`, `source-link` |
   | `account` | sign-in, password reset, and account pages |
   | `catalog` | `plants/`, `favorites/` |
   | `gardens` | the property list, detail, members, season, calendar link, backup, and welcome |
   | `planner` | the layout and bed pages, the plan canvas, and the planner draft |
   | `plantings` | plantings, transplants, and harvests, and the planting editor |
   | `calendar` | the calendar page |
   | `care` | reminders and pest sightings |
   | `today` | the today page |
   | `admin` | the admin pages |

   `web-ui` moves to `libs/web/shared/ui` as `web-shared-ui`. The app keeps
   only the shell: the root component, the routes, and the bootstrap. A route
   still loads its page lazily, from the area's feature library.
3. **Tags.** Every web library is `type:lib`, `scope:web`, and
   `platform:browser`, plus a layer; `scope:web` may use `scope:web`. The web app is one client of every area
   (ADR 0053, decision 3), and its panels cross areas: the bed page shows soil
   tests and pest sightings. Scopes per area would need an allowance for each
   of these, so areas are kept apart by folder and by the kinds instead.
4. **Layers** (amends ADR 0053, decision 2). A new layer `feature` sits at the
   top and may use every layer, other features included; Nx's rule lets a
   feature use another area's feature, which is how the bed page shows the
   pest sightings panel. `ui` may now also use `domain`, which since ADR 0057
   is pure rules with no I/O; the plan canvas needs the layout's geometry.
   `ui` still may not use `data-access`, so a presentational component never
   calls the API. The web's `data-access` libraries take the existing
   `data-access` layer: like the plant providers, they talk to an outside
   service, here the API. `data-access` may use `domain`: the planner's draft
   checks a layout with the layout rules, and the offline reminders queue
   derives reminders as the API does. Adapters depending on the domain is the
   direction AGENTS.md asks for.
5. **The browser boundary** (amends ADR 0053, decision 6). Libraries that only
   run on the server are tagged `platform:node`: `database`, the five
   persistence libraries, `plant-provider`, and `catalog-pipeline`. Lint
   refuses any `platform:browser` project that depends on one, directly or
   not. A library used on both sides has no platform tag: `garden-layout` and
   `care-reminders`, and `auth`, whose `MembershipReader` port every domain
   library names (ADR 0057, decision 6). For those, the existing import rule
   still keeps Node's own modules and `/server` entry points out of the
   browser.
6. **Tests.** A pure function or service keeps a plain `*.spec.ts`, run by
   the root Vitest, as `web-ui`'s are today. A library with component specs
   gets its own `test` target with Angular's unit-test builder. It borrows
   the web app's development build (`buildTarget: web:build:development`)
   and has a `tsconfig.spec.json` that extends the web app's. Each library
   gets a coverage floor, and a move may not lower the coverage of what
   moved.
7. **In small pull requests.** The `shared` libraries come first, because
   every area uses the session, the notices, and the device store. Then the
   planner, whose large files are split as they move (drawing, hit-testing,
   and drag handling apart). Then the other areas, one or two per pull
   request, until the app is only the shell. Each pull request moves every
   import of what it moved, with no re-export left behind, and keeps the
   initial bundle within its budget.

Not chosen:

- One library per area, with no kinds. That is fewer projects, but no rule
  could keep the API out of a presentational component.
- A scope per web area. See decision 3.
- `@nx/angular` and its generators. Library `project.json` files are short
  and written by hand, as the existing ones are; the generator is a new
  dependency for no new capability.

## Consequences

- A new web feature starts in its area's libraries, and lint checks which
  kinds and which server code it may use.
- Nx builds and tests only the web libraries a change affects.
- There are more projects: up to four per area. An area grows a kind only when
  it has code of that kind.
- Component specs in libraries build through the web app's configuration, so
  a change to that build configuration reaches every web library's tests.
