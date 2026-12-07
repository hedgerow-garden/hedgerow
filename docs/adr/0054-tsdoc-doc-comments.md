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
2. **Lint checks tag syntax with `eslint-plugin-tsdoc`** (`tsdoc/syntax`),
   the TSDoc project's own parser, in library and app code. It fails on an
   unknown tag, a `@param` without TSDoc's hyphen, a JSDoc `{type}`, a stray
   `@` in prose, and a broken code span.
3. **`eslint-plugin-jsdoc` checks parameter names** (`check-param-names`),
   which TSDoc does not: a `@param` must name a real parameter, but not every
   parameter needs one. Its 65.x releases misread a parameter with an inline
   object type when an earlier one has no tag (#417), so a one-line fix is
   applied at install with `patch-package` (`patches/`), and the same fix is
   proposed upstream (gajus/eslint-plugin-jsdoc#2004).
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
- `eslint-plugin-tsdoc` 0.5 brings its own TypeScript 5.9 for
  `@typescript-eslint/utils`. It stays in the plugin's folder, is used only to
  define the rule, and does not type-check our code.
- After a Dependabot bump of `eslint-plugin-jsdoc`, `npm ci` warns that the
  patch was made for another version, or fails if it no longer applies. Delete `patches/eslint-plugin-jsdoc+*.patch` once
  a release includes the fix; if the patch is still needed, recreate it with
  `npx patch-package eslint-plugin-jsdoc`.
- Amended in #407's second pull request: the first version used three jsdoc
  rules for tag syntax and rejected `eslint-plugin-tsdoc` for its second
  TypeScript; that copy turned out to be harmless, and the TSDoc parser found
  three mistakes the jsdoc rules missed.
