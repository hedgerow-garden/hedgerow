import { defineConfig } from 'vitest/config';
import path from 'node:path';

/** The workspace root: every alias and coverage path is relative to it. */
const root = import.meta.dirname;

/** The domain libraries the 80% coverage gate measures. */
const GATED_LIBS = [
  'shared-types',
  'plant-catalog',
  'plant-favorites',
  'plant-provider',
  'plant-catalog-data',
  'database',
  'auth',
  'gardens',
  'planting-calendar',
  'seasonal-plantings',
  'garden-layout',
  'care-reminders',
  'pest-sightings',
  'journal',
  'reminder-delivery',
  'catalog-pipeline',
  'garden-place',
  'units',
];

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Live tests make dozens of requests, sign-ups included (bcrypt on the
    // API's one thread), against one API shared by every file at once: 1-4 s
    // each on a quiet run, past the 5 s default when it starts cold (#270).
    testTimeout: process.env['E2E_LIVE'] === '1' ? 20_000 : 5_000,
    // Unit files share a worker instead of starting one each: 25 s → 9 s, as
    // each worker loads PGlite's WebAssembly once. Every file passes with its
    // files in shuffled order (--sequence.shuffle.files). The live suites keep
    // one worker per file.
    isolate: process.env['E2E_LIVE'] === '1',
    include: ['libs/**/*.spec.ts', 'apps/api/**/*.spec.ts', 'apps/api-e2e/**/*.spec.ts'],
    // Component specs need Angular's compiler: each web project's own `test`
    // target runs them (ADR 0058).
    exclude: ['**/node_modules/**', '**/*.component.spec.ts'],
    // One run measures everything: the 80% gate below covers the domain
    // libraries; scripts/ci/coverage-summary.js reads coverage/all for the
    // whole-codebase table, the per-area floors, and the changed-lines gate.
    coverage: {
      provider: 'v8',
      reporter: ['json', 'html'],
      reportsDirectory: 'coverage/all',
      include: ['apps/*/src/**/*.ts', 'libs/*/src/**/*.ts', 'libs/web/*/*/src/**/*.ts'],
      exclude: [
        '**/*.spec.ts',
        '**/test-memory.ts',
        '**/test-db.ts',
        'libs/web/*/*/src/testing.ts',
        'apps/*-e2e/**',
      ],
      thresholds: {
        [`libs/{${GATED_LIBS.join(',')}}/src/lib/**/!(index).ts`]: {
          lines: 80,
          functions: 80,
          branches: 70,
          statements: 80,
        },
      },
    },
  },
  resolve: {
    alias: {
      '@hedgerow/shared-types': path.resolve(root, 'libs/shared-types/src/index.ts'),
      '@hedgerow/units': path.resolve(root, 'libs/units/src/index.ts'),
      '@hedgerow/plant-catalog': path.resolve(root, 'libs/plant-catalog/src/index.ts'),
      '@hedgerow/plant-provider': path.resolve(root, 'libs/plant-provider/src/index.ts'),
      '@hedgerow/plant-favorites': path.resolve(root, 'libs/plant-favorites/src/index.ts'),
      '@hedgerow/plant-catalog-data': path.resolve(root, 'libs/plant-catalog-data/src/index.ts'),
      // The subpath first: an alias also matches the paths below it.
      '@hedgerow/database/testing': path.resolve(root, 'libs/database/src/testing.ts'),
      '@hedgerow/account-data': path.resolve(root, 'libs/account-data/src/index.ts'),
      '@hedgerow/plantings-data': path.resolve(root, 'libs/plantings-data/src/index.ts'),
      '@hedgerow/gardens-data': path.resolve(root, 'libs/gardens-data/src/index.ts'),
      '@hedgerow/care-data': path.resolve(root, 'libs/care-data/src/index.ts'),
      '@hedgerow/database': path.resolve(root, 'libs/database/src/index.ts'),
      '@hedgerow/auth': path.resolve(root, 'libs/auth/src/index.ts'),
      '@hedgerow/gardens': path.resolve(root, 'libs/gardens/src/index.ts'),
      '@hedgerow/planting-calendar': path.resolve(root, 'libs/planting-calendar/src/index.ts'),
      '@hedgerow/planting-calendar/this-week': path.resolve(
        root,
        'libs/planting-calendar/src/lib/this-week.ts',
      ),
      '@hedgerow/seasonal-plantings': path.resolve(root, 'libs/seasonal-plantings/src/index.ts'),
      '@hedgerow/seasonal-plantings/dates': path.resolve(
        root,
        'libs/seasonal-plantings/src/lib/dates.ts',
      ),
      '@hedgerow/seasonal-plantings/beds': path.resolve(
        root,
        'libs/seasonal-plantings/src/lib/beds.ts',
      ),
      '@hedgerow/seasonal-plantings/group-plantings': path.resolve(
        root,
        'libs/seasonal-plantings/src/lib/group-plantings.ts',
      ),
      '@hedgerow/garden-layout/server': path.resolve(root, 'libs/garden-layout/src/server.ts'),
      '@hedgerow/garden-layout': path.resolve(root, 'libs/garden-layout/src/index.ts'),
      '@hedgerow/garden-layout/evaluate': path.resolve(
        root,
        'libs/garden-layout/src/lib/evaluate-layout.ts',
      ),
      '@hedgerow/garden-layout/rotate': path.resolve(root, 'libs/garden-layout/src/lib/rotate.ts'),
      '@hedgerow/garden-layout/plan-coords': path.resolve(
        root,
        'libs/garden-layout/src/lib/plan-coords.ts',
      ),
      '@hedgerow/garden-layout/hit-test': path.resolve(
        root,
        'libs/garden-layout/src/lib/hit-test.ts',
      ),
      '@hedgerow/garden-layout/footprint': path.resolve(
        root,
        'libs/garden-layout/src/lib/footprint.ts',
      ),
      '@hedgerow/garden-layout/plan-drawing': path.resolve(
        root,
        'libs/garden-layout/src/lib/plan-drawing.ts',
      ),
      '@hedgerow/garden-layout/plan-gestures': path.resolve(
        root,
        'libs/garden-layout/src/lib/plan-gestures.ts',
      ),
      '@hedgerow/garden-layout/drop': path.resolve(root, 'libs/garden-layout/src/lib/drop.ts'),
      '@hedgerow/garden-layout/drawable-beds': path.resolve(
        root,
        'libs/garden-layout/src/lib/drawable-beds.ts',
      ),
      '@hedgerow/garden-layout/overview-labels': path.resolve(
        root,
        'libs/garden-layout/src/lib/overview-labels.ts',
      ),
      '@hedgerow/care-reminders': path.resolve(root, 'libs/care-reminders/src/index.ts'),
      '@hedgerow/pest-sightings': path.resolve(root, 'libs/pest-sightings/src/index.ts'),
      '@hedgerow/journal': path.resolve(root, 'libs/journal/src/index.ts'),
      '@hedgerow/seed-packets': path.resolve(root, 'libs/seed-packets/src/index.ts'),
      '@hedgerow/garden-varieties': path.resolve(root, 'libs/garden-varieties/src/index.ts'),
      '@hedgerow/journal-data': path.resolve(root, 'libs/journal-data/src/index.ts'),
      '@hedgerow/web-journal-data-access': path.resolve(
        root,
        'libs/web/journal/data-access/src/index.ts',
      ),
      '@hedgerow/reminder-delivery': path.resolve(root, 'libs/reminder-delivery/src/index.ts'),
      '@hedgerow/care-reminders/derive': path.resolve(
        root,
        'libs/care-reminders/src/lib/derive-export.ts',
      ),
      '@hedgerow/web-gardens-data-access': path.resolve(
        root,
        'libs/web/gardens/data-access/src/index.ts',
      ),
      '@hedgerow/web-plantings-data-access/testing': path.resolve(
        root,
        'libs/web/plantings/data-access/src/testing.ts',
      ),
      '@hedgerow/web-plantings-data-access': path.resolve(
        root,
        'libs/web/plantings/data-access/src/index.ts',
      ),
      '@hedgerow/web-planner-data-access': path.resolve(
        root,
        'libs/web/planner/data-access/src/index.ts',
      ),
      '@hedgerow/web-calendar-data-access': path.resolve(
        root,
        'libs/web/calendar/data-access/src/index.ts',
      ),
      '@hedgerow/web-care-data-access': path.resolve(
        root,
        'libs/web/care/data-access/src/index.ts',
      ),
      '@hedgerow/web-catalog-data-access': path.resolve(
        root,
        'libs/web/catalog/data-access/src/index.ts',
      ),
      '@hedgerow/web-shared-util': path.resolve(root, 'libs/web/shared/util/src/index.ts'),
      '@hedgerow/web-shared-ui/testing': path.resolve(root, 'libs/web/shared/ui/src/testing.ts'),
      '@hedgerow/web-shared-ui': path.resolve(root, 'libs/web/shared/ui/src/index.ts'),
      '@hedgerow/web-shared-data-access': path.resolve(
        root,
        'libs/web/shared/data-access/src/index.ts',
      ),
      '@hedgerow/catalog-pipeline': path.resolve(root, 'libs/catalog-pipeline/src/index.ts'),
      '@hedgerow/garden-place/embed-map': path.resolve(
        root,
        'libs/garden-place/src/lib/embed-map.ts',
      ),
      '@hedgerow/garden-place': path.resolve(root, 'libs/garden-place/src/index.ts'),
    },
  },
});
