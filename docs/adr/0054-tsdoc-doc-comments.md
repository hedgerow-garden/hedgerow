# ADR 0054: Doc comments are TSDoc

## Status

Accepted.

## Context

ADR 0050 made every exported function and class in a library carry a doc
comment, and #406 finished that. AGENTS.md then said to write sentences, "not
`@param` or `@returns` tags". So what the signature can't say (units, what
`null` means, what is thrown, the ADR behind it) sat in one paragraph:

- An editor's signature help shows a parameter's own text while it is being
  typed, but only from a `@param` tag. Units such as "in inches" were not
  shown at the point they matter.
- A reference generator such as TypeDoc builds its parameter and return
  sections from tags, and makes `{@link}` a link.

TSDoc is the standard tag syntax for TypeScript doc comments, read by
TypeDoc and API Extractor; the TypeScript language service shows the same
tags in the editor.

## Decision

1. **Doc comments use TSDoc tags where they add information,** and only
   there: `@param name - …` for units, ranges, and what `null` means;
   `@returns` for what an empty or `null` result means; `@throws` for a
   domain error; `{@link Name}` for another export; `@see` for an ADR; and
   `@deprecated` with what to use instead. A tag that only restates the type is
   left out. AGENTS.md, "Clean code and design", states the rule.
2. **Lint checks the tags with `eslint-plugin-jsdoc`, already installed,** in
   TypeScript mode, in library and app code:
   - tag names must be JSDoc or TSDoc ones (`check-tag-names`);
   - a `@param` must name a real parameter, but not every parameter needs one
     (`check-param-names`);
   - `@param` takes TSDoc's hyphen (`require-hyphen-before-param-description`);
   - no `{type}` in a tag (`no-types`).
3. **No `eslint-plugin-tsdoc`.** Its current release (0.5.x) depends on
   `@typescript-eslint/utils` 8.56, whose TypeScript peer is below 6, so it
   would install a second TypeScript beside the repository's 6.0. The jsdoc
   rules above catch the same mistakes that matter here: unknown tags, stale
   parameter names, and JSDoc-style types.
4. **The comments are converted library by library** (#407), moving wording
   that is already in each summary into tags.

## Consequences

- Units, `null` results, and errors show in signature help and on hover, and
  `{@link}` is clickable in the editor.
- The comments are ready for a generated reference. TypeDoc itself waits:
  its current release (0.28) breaks under the repository's `minimatch` 11
  override (GHSA-g3hv-75wg-m249), so #407 tracks adding it.
- Lint cannot check that a `{@link}` target exists; TypeDoc's validation will
  when it runs.
