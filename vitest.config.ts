import { defineConfig } from 'vitest/config';
import path from 'node:path';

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
  'reminder-delivery',
  'web-ui',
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
    include: [
      'libs/**/*.spec.ts',
      'apps/api/**/*.spec.ts',
      'apps/api-e2e/**/*.spec.ts',
      'apps/web/src/app/gardens/planner-draft.service.spec.ts',
      'apps/web/src/app/gardens/unsaved-layout.spec.ts',
      'apps/web/src/app/today/today-groups.spec.ts',
      'apps/web/src/app/ui/crop-icons.spec.ts',
      'apps/web/src/app/gardens/starter-crops.spec.ts',
      'apps/web/src/app/gardens/water-note.spec.ts',
      'apps/web/src/app/auth/session-expiry.spec.ts',
      'apps/web/src/app/plants/cached-detail.spec.ts',
    ],
    // One run measures everything: the 80% gate below covers the domain
    // libraries; scripts/ci/coverage-summary.js reads coverage/all for the
    // whole-codebase table, the per-area floors, and the changed-lines gate.
    coverage: {
      provider: 'v8',
      reporter: ['json', 'html'],
      reportsDirectory: 'coverage/all',
      include: ['apps/*/src/**/*.ts', 'libs/*/src/**/*.ts'],
      exclude: ['**/*.spec.ts', '**/test-memory.ts', '**/test-db.ts', 'apps/*-e2e/**'],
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
      '@hedgerow/shared-types': path.resolve(__dirname, 'libs/shared-types/src/index.ts'),
      '@hedgerow/units': path.resolve(__dirname, 'libs/units/src/index.ts'),
      '@hedgerow/plant-catalog': path.resolve(__dirname, 'libs/plant-catalog/src/index.ts'),
      '@hedgerow/plant-provider': path.resolve(__dirname, 'libs/plant-provider/src/index.ts'),
      '@hedgerow/plant-favorites': path.resolve(__dirname, 'libs/plant-favorites/src/index.ts'),
      '@hedgerow/plant-catalog-data': path.resolve(
        __dirname,
        'libs/plant-catalog-data/src/index.ts',
      ),
      // The subpath first: an alias also matches the paths below it.
      '@hedgerow/database/testing': path.resolve(__dirname, 'libs/database/src/testing.ts'),
      '@hedgerow/account-data': path.resolve(__dirname, 'libs/account-data/src/index.ts'),
      '@hedgerow/plantings-data': path.resolve(__dirname, 'libs/plantings-data/src/index.ts'),
      '@hedgerow/gardens-data': path.resolve(__dirname, 'libs/gardens-data/src/index.ts'),
      '@hedgerow/care-data': path.resolve(__dirname, 'libs/care-data/src/index.ts'),
      '@hedgerow/database': path.resolve(__dirname, 'libs/database/src/index.ts'),
      '@hedgerow/auth': path.resolve(__dirname, 'libs/auth/src/index.ts'),
      '@hedgerow/gardens': path.resolve(__dirname, 'libs/gardens/src/index.ts'),
      '@hedgerow/planting-calendar': path.resolve(__dirname, 'libs/planting-calendar/src/index.ts'),
      '@hedgerow/planting-calendar/this-week': path.resolve(
        __dirname,
        'libs/planting-calendar/src/lib/this-week.ts',
      ),
      '@hedgerow/seasonal-plantings': path.resolve(
        __dirname,
        'libs/seasonal-plantings/src/index.ts',
      ),
      '@hedgerow/seasonal-plantings/dates': path.resolve(
        __dirname,
        'libs/seasonal-plantings/src/lib/dates.ts',
      ),
      '@hedgerow/seasonal-plantings/beds': path.resolve(
        __dirname,
        'libs/seasonal-plantings/src/lib/beds.ts',
      ),
      '@hedgerow/seasonal-plantings/group-plantings': path.resolve(
        __dirname,
        'libs/seasonal-plantings/src/lib/group-plantings.ts',
      ),
      '@hedgerow/garden-layout/server': path.resolve(__dirname, 'libs/garden-layout/src/server.ts'),
      '@hedgerow/garden-layout': path.resolve(__dirname, 'libs/garden-layout/src/index.ts'),
      '@hedgerow/garden-layout/evaluate': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/evaluate-layout.ts',
      ),
      '@hedgerow/garden-layout/rotate': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/rotate.ts',
      ),
      '@hedgerow/garden-layout/plan-coords': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/plan-coords.ts',
      ),
      '@hedgerow/garden-layout/hit-test': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/hit-test.ts',
      ),
      '@hedgerow/garden-layout/footprint': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/footprint.ts',
      ),
      '@hedgerow/garden-layout/plan-drawing': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/plan-drawing.ts',
      ),
      '@hedgerow/garden-layout/drop': path.resolve(__dirname, 'libs/garden-layout/src/lib/drop.ts'),
      '@hedgerow/garden-layout/drawable-beds': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/drawable-beds.ts',
      ),
      '@hedgerow/garden-layout/overview-labels': path.resolve(
        __dirname,
        'libs/garden-layout/src/lib/overview-labels.ts',
      ),
      '@hedgerow/care-reminders': path.resolve(__dirname, 'libs/care-reminders/src/index.ts'),
      '@hedgerow/pest-sightings': path.resolve(__dirname, 'libs/pest-sightings/src/index.ts'),
      '@hedgerow/reminder-delivery': path.resolve(__dirname, 'libs/reminder-delivery/src/index.ts'),
      '@hedgerow/care-reminders/derive': path.resolve(
        __dirname,
        'libs/care-reminders/src/lib/derive-export.ts',
      ),
      '@hedgerow/web-ui': path.resolve(__dirname, 'libs/web-ui/src/index.ts'),
      '@hedgerow/catalog-pipeline': path.resolve(__dirname, 'libs/catalog-pipeline/src/index.ts'),
      '@hedgerow/garden-place/embed-map': path.resolve(
        __dirname,
        'libs/garden-place/src/lib/embed-map.ts',
      ),
      '@hedgerow/garden-place': path.resolve(__dirname, 'libs/garden-place/src/index.ts'),
    },
  },
});
