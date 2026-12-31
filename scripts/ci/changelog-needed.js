#!/usr/bin/env node
// Whether a pull request needs a line in CHANGELOG.md (CONTRIBUTING.md,
// "Changelog"). Households and operators read the changelog, so a change only
// contributors see needs no line: CI and workflows, tests, contributor docs,
// editor config, and package.json scripts or development dependencies. Anything
// else needs one, including README.md and docs/deploy.md, which operators read.
//
// Decided from the changed files, so contributors from forks, who cannot add
// labels, are not asked for one. The skip-changelog label stays as a
// maintainer's override for what these rules cannot judge.
//
//   node scripts/ci/changelog-needed.js selfcheck
//   node scripts/ci/changelog-needed.js decide <files> <base-package.json> <head-package.json>
//     prints "needed" and the files that need it, one per line, or "not-needed"
'use strict';

const fs = require('fs');

const CONTRIBUTOR_EXACT = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'docs/design-system.md',
  'docs/e2e-contract.md',
  '.editorconfig',
  '.prettierrc',
  '.prettierignore',
  '.gitignore',
  '.git-blame-ignore-revs',
  'eslint.config.mjs',
  'knip.json',
  'nx.json',
  'tsconfig.eslint.json',
  'tsconfig.spec.json',
  'vitest.config.mts',
]);
const CONTRIBUTOR_PREFIXES = [
  '.github/',
  '.vscode/',
  'scripts/ci/',
  'docs/adr/',
  'apps/api-e2e/',
  'apps/web-e2e/',
];

/** A file only contributors see: CI, tests, contributor docs, editor config. */
function contributorOnly(path) {
  if (CONTRIBUTOR_EXACT.has(path)) return true;
  if (path.endsWith('.spec.ts')) return true;
  return CONTRIBUTOR_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** JSON with object keys sorted at every level, so key order never matters. */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** package.json without the fields only contributors use. */
function userFacingPackage(json) {
  const { scripts: _scripts, devDependencies: _dev, ...rest } = JSON.parse(json);
  return stable(rest);
}

function dependencies(json) {
  return stable(JSON.parse(json).dependencies || {});
}

/** The changed files that households or operators could notice. */
function filesNeedingLine(files, basePackageJson, headPackageJson) {
  const packageUnchanged =
    userFacingPackage(basePackageJson) === userFacingPackage(headPackageJson);
  return files.filter((file) => {
    if (file === 'CHANGELOG.md' || contributorOnly(file)) return false;
    if (file === 'package.json') return !packageUnchanged;
    // ponytail: a lockfile change with the same production dependencies is
    // taken as a development-only bump; a hand-edited lockfile that moves a
    // production dependency's transitive version would pass. Dependabot, which
    // makes nearly all lockfile changes, is exempt anyway. If one ever slips
    // through, compare the resolved production trees (`npm ls --omit=dev`).
    if (file === 'package-lock.json') {
      return dependencies(basePackageJson) !== dependencies(headPackageJson);
    }
    return true;
  });
}

function selfcheck() {
  const base = JSON.stringify({
    name: 'x',
    scripts: { a: 'a' },
    dependencies: { pg: '^8.0.0' },
    devDependencies: { nx: '1' },
  });
  const scriptOnly = base.replace('"a":"a"', '"a":"a && prettier"');
  const devOnly = base.replace('"nx":"1"', '"nx":"2"');
  const prod = base.replace('"pg":"^8.0.0"', '"pg":"^9.0.0"');
  const overrides = JSON.stringify({ ...JSON.parse(base), overrides: { minimatch: '11' } });
  const cases = [
    // Only contributors see these.
    [[], ['.github/workflows/ci.yml', '.github/ISSUE_TEMPLATE/bug.yml']],
    [[], ['scripts/ci/e2e.sh', 'apps/web-e2e/src/x.spec.ts', 'apps/api-e2e/src/y.ts']],
    [[], ['libs/gardens/src/lib/garden-service.spec.ts']],
    [[], ['CONTRIBUTING.md', 'AGENTS.md', 'docs/adr/0049-x.md', '.vscode/settings.json']],
    [[], ['nx.json', 'eslint.config.mjs']],
    [[], ['package.json'], base, scriptOnly],
    [[], ['package.json', 'package-lock.json'], base, devOnly],
    [[], ['CHANGELOG.md']],
    // Key order alone is no change.
    [
      [],
      ['package.json'],
      base,
      JSON.stringify({
        devDependencies: { nx: '1' },
        dependencies: { pg: '^8.0.0' },
        scripts: { a: 'a' },
        name: 'x',
      }),
    ],
    [[], []],
    // Households or operators could notice these.
    [['apps/web/src/main.ts'], ['apps/web/src/main.ts', 'scripts/ci/e2e.sh']],
    [
      ['README.md', 'docs/deploy.md'],
      ['README.md', 'docs/deploy.md'],
    ],
    [['Dockerfile.web'], ['Dockerfile.web']],
    [['deploy/compose.yaml'], ['deploy/compose.yaml']],
    [['package.json', 'package-lock.json'], ['package.json', 'package-lock.json'], base, prod],
    [['package.json'], ['package.json'], base, overrides],
    [['libs/x/migrations/0020_x.sql'], ['libs/x/migrations/0020_x.sql']],
    // A test helper that is not a spec is still code.
    [['libs/gardens/src/lib/test-memory.ts'], ['libs/gardens/src/lib/test-memory.ts']],
    // A path that merely contains ".github" is not the .github folder.
    [['apps/web/src/.github-like.ts'], ['apps/web/src/.github-like.ts']],
  ];
  for (const [expected, files, left = base, right = base] of cases) {
    const got = filesNeedingLine(files, left, right);
    if (JSON.stringify(got) !== JSON.stringify(expected)) {
      console.error('changelog-needed selfcheck failed', files, '→', got, 'expected', expected);
      process.exit(1);
    }
  }
  console.log('changelog-needed selfcheck ok');
}

function decide(filesPath, basePath, headPath) {
  const files = fs
    .readFileSync(filesPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const read = (path) => (fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '{}');
  const needing = filesNeedingLine(files, read(basePath), read(headPath));
  console.log(needing.length ? ['needed', ...needing].join('\n') : 'not-needed');
}

if (process.argv[2] === 'selfcheck') {
  selfcheck();
} else if (process.argv[2] === 'decide') {
  decide(process.argv[3], process.argv[4], process.argv[5]);
} else {
  console.error(
    'usage: changelog-needed.js selfcheck | decide <files> <base-package.json> <head-package.json>',
  );
  process.exit(2);
}
