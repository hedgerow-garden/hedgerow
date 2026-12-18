# ADR 0053: Module boundaries by scope and layer

## Status

Accepted (#399). Decisions 2 and 5 are amended by ADR 0057: the database and its repositories are a `persistence` layer, split by area. Decisions 2 and 6 are amended by ADR 0058: the web's `feature` layer, `ui` using `domain`, and `platform` tags for the browser boundary.

## Context

Every Nx project has tags, and `@nx/enforce-module-boundaries` (in
`eslint.config.mjs`) checks imports against them. Until now the rules covered
layers, and scopes only for the two apps, so any library could import any
other area. Nobody chose these edges; they just appeared:

- `reminder-delivery` imported the layout library only to format a
  temperature, and `care-reminders` was about to do the same for a rootstock
  helper (#398 moved that one to `shared-types`).
- `web-ui` had no layer tag, so no layer rule applied to it.
- `plant-catalog-data` was tagged `scope:plant`, but it holds every table:
  gardens, beds, plantings, and care, not only plants. Every area depends on
  it, so a scope rule could not exclude `scope:plant` from any area.

## Decision

1. **Every library has a scope and a layer.** The table in
   `CONTRIBUTING.md` lists them.
2. **Layers**, lowest first. A library uses its own layer or lower, except
   `ui`, which uses only `types`, `util`, and `ui`:
   - `types`: shared contracts (`shared-types`);
   - `util`: pure helpers with no domain rules (`units`);
   - `data-access`: the database and outside providers;
   - `domain`: the rules of an area;
   - `ui`: browser-only helpers (`web-ui`).
3. **Scopes.** An area uses `scope:shared` and only the areas listed here:
   - `plant`, `pipeline`: `plant`;
   - `care`: `plant` for a pest's guidance on a sighting, and `calendar` for
     this week's sowing windows in the daily reminder;
   - `gardens`, `calendar`, `plantings`, and `layout`: themselves only;
   - the web app: every area except `plant` and `pipeline` (catalog search
     and import are the server's);
   - the API: every area.
4. **Display units are a library of their own**, `units` (`scope:shared`,
   `layer:util`). They moved out of `garden-layout`: the plant page, harvests,
   and reminders use them, and none of these is the layout.
5. **`plant-catalog-data` is `scope:shared`** while it holds the whole
   database. #400 splits it by area, and each part then takes its area's
   scope.
6. **The browser bundle** is guarded by the existing import rule for server
   entry points, not by a tag rule. Nx's `notDependOnLibsWithTags` is
   transitive: it would refuse `garden-layout`, which has a server entry that
   uses the database. Add the tag rule once #400 and #401 separate the
   two.

A dependency these rules refuse is a design question to raise in review. Do
not add it to `allow`.

## Consequences

- Lint fails on a new import from one area into another. Allowing it means
  changing this ADR and the rules together.
- Adding a library means choosing its scope and layer, and a new area needs
  its own rule.
- The two allowances `care` has are real coupling, recorded here. If either
  grows, the shared piece should move into a library of its own, as units
  did.
