# ADR 0059: OpenAPI from zod schemas

## Status

Accepted (#408).

## Context

The REST API had no description of its routes, so a developer or operator
had to read the controllers to learn what a route takes and returns. The
standard description is an OpenAPI document, and Swagger UI shows it in a
browser.

The contracts did not have one source:

- requests were checked by zod schemas in `shared-types`, which each handler
  ran with its own `safeParse` (about 50 places), next to a TypeScript
  interface for the same body that could disagree with it;
- responses were TypeScript interfaces only, which nothing checks at run time.

`@nestjs/swagger` describes routes from DTO classes. Writing classes beside
the interfaces would be the second set of types that principle VI forbids.
Nest 12 and `@nestjs/swagger` 12 also accept Standard Schema, which zod 4
implements: a `@Body({ schema })` parameter is checked by a pipe and
documented from the same schema.

## Decision

1. **Zod is the one source for every contract.** Each type that crosses the
   API is a zod schema in `shared-types`, and its type is derived from it:
   - `export interface BedDto extends z.infer<typeof bedSchema> {}` for an
     answer, and `z.input` for a request body, which is what a client sends
     before defaults and trimming. The interface form keeps a hover on the
     name short (`interface BedDto`, with its doc) where a type alias shows
     the whole object. Lint allows exactly this empty interface
     (`no-empty-object-type` with `allowInterfaces: 'with-single-extends'`).
   - Field docs are `/** */` comments in the `z.object({…})`. They carry
     through `z.infer` to hovers on the fields. A nested object is a named
     schema of its own; inline, its field comments are lost.
   - Each schema has `.meta({ id })`, which names it as a component of the
     spec, and a one-line `description` where it is an object. Field comments
     are not copied into the spec.
   - Response ids are `z.guid()`, any 8-4-4-4-12 hex id, so a fixture's id
     cannot fail an answer; request ids stay `z.uuid()`.
2. **Requests** name their schema on the parameter, `@Body({ schema })` or
   `@Query({ schema })`. One global `StandardSchemaValidationPipe` parses
   them and answers the first problem as a `VALIDATION_ERROR`, as the
   handlers did. A message meant for a household belongs in the schema.
3. **Answers** are declared with `@Returns(schema, { status, isArray })`,
   which documents them and sets `@SerializeOptions({ schema })`. The global
   `StandardSchemaSerializerInterceptor` parses each answer by its schema
   before it leaves: a field the schema does not name is dropped, so a new
   column cannot leak, and a wrong shape fails as a 500 that the API's tests
   catch. A list is parsed item by item, so `@Returns` takes the item's
   schema with `isArray`. A route that answers nothing has
   `@ApiNoContentResponse()`.
4. **The spec** is built by `@nestjs/swagger` from the routes. It is
   OpenAPI 3.0, which `@nestjs/swagger` writes; every client and viewer reads
   it. With `API_DOCS=true`, which `nx serve api` and the e2e stack set, the
   API serves it at `/api/openapi.json` and `/api/openapi.yaml`, with Swagger
   UI at `/api/docs`. Without it the API serves none of them. It is off by
   default, rather than off only when `NODE_ENV=production`, so an API
   started some other way does not advertise its routes (#515).
5. **A test keeps it complete.** `api-docs.spec.ts` builds the document from
   the app and fails when a route has no answer schema, or a body or query is
   read without one, outside a list of controllers not yet converted. The list
   may only shrink: the test also fails when a listed controller is complete.
6. **Builds emit decorator metadata.** `@nestjs/swagger` finds a route's
   parameters through `design:paramtypes`, which `tsconfig` asks for but
   esbuild and tsx drop. The API bundle compiles the API's own decorated
   files with TypeScript, and `nx serve api` runs that same build in watch
   mode instead of tsx. The bundle also defines `import.meta.url`, which
   `@nestjs/swagger` uses as it loads.
7. **Staged.** The first pull request converts the pest areas; later ones
   convert a few areas each and take their controllers off the list.

## Consequences

- One schema gives the type, the request check, the answer check, and the
  spec, so they cannot drift apart.
- Every converted answer costs a parse. The answers are small: 500 pest
  sightings parse in about 0.3 ms.
- An answer that does not match its schema now fails instead of reaching the
  web app. The API end-to-end suite exercises every route, so a mismatch
  shows there first.
- The development server is the production build, so a bundling problem
  shows in development rather than only in the image.
- Publishing the spec with the generated reference waits on #407.

## Alternatives considered

- **Classes for `@nestjs/swagger`**, its usual route: a second set of types.
- **Generating schemas from the interfaces** (ts-json-schema-generator):
  answers would be documented but never checked, and request interfaces would
  still sit beside their zod schemas.
- **A hand-built spec from `z.toJSONSchema()`**: OpenAPI 3.1, but our own route
  discovery and serving, which Nest 12 now provides.
- **`nestjs-zod`**: supports Nest only up to 11, and Nest 12 does natively
  what it added.
