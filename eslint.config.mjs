import angular from 'angular-eslint';
import nxPlugin from '@nx/eslint-plugin';
import tseslint from 'typescript-eslint';
import sonarjs from 'eslint-plugin-sonarjs';
import jsdoc from 'eslint-plugin-jsdoc';
import tsdoc from 'eslint-plugin-tsdoc';
import playwright from 'eslint-plugin-playwright';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'build/**',
      'node_modules/**',
      'coverage/**',
      '.nx/**',
      'apps/web/.angular/**',
      '**/*.min.js',
    ],
  },
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.strictTypeChecked, sonarjs.configs.recommended],
    languageOptions: {
      parserOptions: { project: './tsconfig.eslint.json', tsconfigRootDir: import.meta.dirname },
    },
    plugins: { '@nx': nxPlugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // `interface BedDto extends z.infer<typeof bedSchema> {}` names a schema's
      // type, so a hover shows `BedDto` and its doc, not the whole object (ADR 0059).
      '@typescript-eslint/no-empty-object-type': [
        'error',
        { allowInterfaces: 'with-single-extends' },
      ],
      // Fakes and fixtures implement Promise-returning interfaces without awaiting.
      '@typescript-eslint/require-await': 'off',
      // Angular's HttpErrorResponse is the error HttpClient throws; it does not extend Error.
      '@typescript-eslint/only-throw-error': [
        'error',
        { allow: [{ from: 'package', package: '@angular/common', name: 'HttpErrorResponse' }] },
      ],
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // Duplicates the rule above, without its options.
      'sonarjs/no-unused-vars': 'off',
      // Numbers and booleans read fine in messages and keys.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true },
      ],
      // `() => void x()` and `(e) => this.save(e)` are deliberate shorthand.
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      'sonarjs/no-nested-conditional': 'off',
      // `navigator.onLine === false` is deliberate: Node's navigator has no
      // onLine, so `!navigator.onLine` would read as offline in tests.
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'off',
      // Values from the database, JSON, and IndexedDB caches are typed as
      // their schema says, not as they arrive (pg counts are strings, old
      // cached rows lack new fields): these rules would remove the guards.
      '@typescript-eslint/no-unnecessary-condition': 'off',
      '@typescript-eslint/no-unnecessary-type-conversion': 'off',
      'sonarjs/different-types-comparison': 'off',
      // Code-unit order is deterministic for ids and ISO dates; localeCompare is not.
      'sonarjs/no-alphabetical-sort': 'off',
      // Nest modules are decorated empty classes.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      // Framework options and test fakes are object literals for classes.
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      // Angular guards return boolean | UrlTree by design.
      'sonarjs/function-return-type': 'off',
      // @typescript-eslint/no-deprecated already reports these, with the reason.
      'sonarjs/deprecation': 'off',
      // Style: `void` in tests and type-only aliases that name a meaning.
      'sonarjs/prefer-regexp-exec': 'off',
      'sonarjs/no-nested-template-literals': 'off',
      'sonarjs/redundant-type-aliases': 'off',
      // `x?: T | undefined` mirrors DTO types that allow undefined explicitly.
      'sonarjs/no-redundant-optional': 'off',
      // Angular components start their first load in the constructor.
      'sonarjs/no-async-constructor': 'off',
      // Functions above 15 carry a ponytail: disable naming their score.
      'sonarjs/cognitive-complexity': ['error', 15],
      // Past four parameters, one options object (AGENTS.md, "Functions");
      // constructors too, with one object of their ports (#465).
      '@typescript-eslint/max-params': ['error', { max: 4 }],
      // One spelling per kind of name (AGENTS.md, "Names and docs").
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allow',
        },
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'enumMember', format: ['PascalCase', 'UPPER_CASE'] },
        // Wire formats, headers, and SQL columns keep their own spelling.
        {
          selector: ['objectLiteralProperty', 'typeProperty', 'objectLiteralMethod'],
          format: null,
        },
        { selector: 'import', format: null },
      ],
      '@nx/enforce-module-boundaries': [
        'error',
        {
          enforceBuildableLibDependency: false,
          allow: [],
          // Which libraries may use which: ADR 0053. A dependency these
          // rules refuse is a design question for review, not for an `allow`.
          depConstraints: [
            {
              sourceTag: 'type:app',
              onlyDependOnLibsWithTags: ['type:lib'],
            },
            {
              sourceTag: 'type:e2e',
              onlyDependOnLibsWithTags: ['type:lib', 'type:app'],
            },
            // Layers: types < util < data-access, persistence; domain uses
            // data-access but reads the database only through its own ports,
            // which the API fills with persistence repositories (ADR 0057).
            // In the web: feature on top, ui (browser only, never the API)
            // beside it, and the API services as data-access (ADR 0058).
            {
              sourceTag: 'layer:types',
              onlyDependOnLibsWithTags: ['layer:types'],
            },
            {
              sourceTag: 'layer:util',
              onlyDependOnLibsWithTags: ['layer:types', 'layer:util'],
            },
            {
              // Adapters point inward: the web's API services and offline
              // queues apply the pure domain rules (ADR 0058).
              sourceTag: 'layer:data-access',
              onlyDependOnLibsWithTags: [
                'layer:types',
                'layer:util',
                'layer:data-access',
                'layer:domain',
              ],
            },
            {
              sourceTag: 'layer:persistence',
              onlyDependOnLibsWithTags: ['layer:types', 'layer:util', 'layer:persistence'],
            },
            {
              sourceTag: 'layer:domain',
              onlyDependOnLibsWithTags: [
                'layer:types',
                'layer:util',
                'layer:data-access',
                'layer:domain',
              ],
            },
            {
              sourceTag: 'layer:ui',
              onlyDependOnLibsWithTags: ['layer:types', 'layer:util', 'layer:domain', 'layer:ui'],
            },
            {
              sourceTag: 'layer:feature',
              onlyDependOnLibsWithTags: [
                'layer:types',
                'layer:util',
                'layer:data-access',
                'layer:domain',
                'layer:ui',
                'layer:feature',
              ],
            },
            // Server-only libraries stay out of the browser, however
            // indirectly (ADR 0058).
            {
              sourceTag: 'platform:browser',
              notDependOnLibsWithTags: ['platform:node'],
            },
            // Scopes: an area uses shared code and only the areas named here.
            {
              sourceTag: 'scope:shared',
              onlyDependOnLibsWithTags: ['scope:shared'],
            },
            {
              sourceTag: 'scope:plant',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:plant'],
            },
            {
              sourceTag: 'scope:pipeline',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:plant'],
            },
            {
              sourceTag: 'scope:gardens',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:gardens'],
            },
            {
              sourceTag: 'scope:calendar',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:calendar'],
            },
            {
              sourceTag: 'scope:plantings',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:plantings'],
            },
            {
              sourceTag: 'scope:layout',
              onlyDependOnLibsWithTags: ['scope:shared', 'scope:layout'],
            },
            {
              // A sighting shows the pest's guidance; the daily reminder lists this week's sowings.
              sourceTag: 'scope:care',
              onlyDependOnLibsWithTags: [
                'scope:shared',
                'scope:care',
                'scope:plant',
                'scope:calendar',
              ],
            },
            {
              // Not the catalog import or plant search. The rule below keeps
              // server code (the database) out of the browser bundle.
              sourceTag: 'scope:web',
              onlyDependOnLibsWithTags: [
                'scope:shared',
                'scope:web',
                'scope:gardens',
                'scope:calendar',
                'scope:plantings',
                'scope:layout',
                'scope:care',
              ],
            },
            {
              sourceTag: 'scope:api',
              onlyDependOnLibsWithTags: [
                'scope:shared',
                'scope:plant',
                'scope:gardens',
                'scope:calendar',
                'scope:plantings',
                'scope:layout',
                'scope:care',
                'scope:pipeline',
              ],
            },
          ],
        },
      ],
    },
  },
  {
    // A library's exported functions and classes are its public interface
    // (principle I): each says what it is for in a doc comment.
    files: ['libs/*/src/**/*.ts'],
    ignores: ['**/*.spec.ts', '**/test-db.ts', '**/test-memory.ts'],
    plugins: { jsdoc },
    rules: {
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: { FunctionDeclaration: true, ClassDeclaration: true },
        },
      ],
    },
  },
  {
    // Doc comments are TSDoc (ADR 0054): tags are optional, but a tag that is
    // there must parse as TSDoc (tsdoc/syntax, the TSDoc project's own parser)
    // and a @param must name a real parameter.
    files: ['libs/*/src/**/*.ts', 'apps/*/src/**/*.ts'],
    plugins: { jsdoc, tsdoc },
    settings: { jsdoc: { mode: 'typescript' } },
    rules: {
      'tsdoc/syntax': 'error',
      'jsdoc/check-param-names': [
        'error',
        { checkDestructured: false, disableMissingParamChecks: true },
      ],
      'jsdoc/empty-tags': 'error',
    },
  },
  {
    // Vitest's asymmetric matchers and mock.calls are typed any. Test helpers
    // and the live/browser suites follow the same rules as specs.
    files: ['**/*.spec.ts', 'apps/*-e2e/**/*.ts', '**/test-db.ts', '**/test-memory.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Fixtures compare exact computed numbers, and use throwaway
      // randomness, local addresses, and plain-http URLs.
      'sonarjs/no-floating-point-equality': 'off',
      'sonarjs/pseudo-random': 'off',
      'sonarjs/no-hardcoded-ip': 'off',
      'sonarjs/no-clear-text-protocols': 'off',
      'sonarjs/no-os-command-from-path': 'off',
      'sonarjs/void-use': 'off',
      'sonarjs/no-misleading-array-reverse': 'off',
      'sonarjs/no-undefined-argument': 'off',
      'sonarjs/prefer-specific-assertions': 'off',
      // Conditional skips (test.skip(!env, reason)) say why.
      'sonarjs/no-skipped-tests': 'off',
      '@typescript-eslint/no-unnecessary-type-parameters': 'off',
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'off',
      'sonarjs/cognitive-complexity': 'off',
    },
  },
  {
    // Nest binds each controller parameter by its decorator (@Param, @Query,
    // @Body), so a route takes one per input it has, named where it is read.
    files: ['apps/api/src/**/*.controller.ts'],
    rules: { '@typescript-eslint/max-params': 'off' },
  },
  {
    // Only the persistence libraries query the database; the layer rule
    // above keeps every other library from importing them (ADR 0057).
    files: ['libs/*/src/**/*.ts'],
    ignores: ['libs/database/**', 'libs/*-data/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['drizzle-orm', 'drizzle-orm/*', 'pg'],
              message: 'Declare a port in this library; the API passes it a repository (ADR 0057).',
            },
          ],
        },
      ],
    },
  },
  {
    // The browser bundle never takes server code: the database, Node's own
    // modules, or a library's server entry point. Specs run under Node.
    files: ['apps/web/src/**/*.ts', 'libs/web/*/*/src/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@hedgerow/garden-place',
              message:
                'Its main entry holds place and weather lookups; import a browser-safe subpath.',
            },
          ],
          patterns: [
            {
              group: ['@hedgerow/plant-catalog-data', '@hedgerow/*/server'],
              message: 'Server-only code; the web app talks to it through the API.',
            },
            {
              group: ['drizzle-orm', 'drizzle-orm/*', 'pg', 'node:*'],
              message: 'Server-only module; it cannot run in the browser.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.ts', 'libs/web/*/*/src/**/*.ts'],
    extends: [...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
  },
  {
    files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {
      // `x != null` deliberately matches both null and undefined.
      '@angular-eslint/template/eqeqeq': ['error', { allowNullOrUndefined: true }],
    },
  },
  {
    // Waits that hold on a slow machine (apps/web-e2e/CONVENTION.md, "Waits").
    files: ['apps/web-e2e/src/**/*.ts'],
    ...playwright.configs['flat/recommended'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // test.skip(!env, reason) says why, as the Vitest suites do.
      'playwright/no-skipped-test': ['warn', { allowConditional: true }],
    },
  },
);
