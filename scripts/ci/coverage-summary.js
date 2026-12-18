#!/usr/bin/env node
// Whole-codebase coverage by Nx project, as a Markdown table (stdout and, in
// GitHub Actions, the job summary).
//
//   node scripts/ci/coverage-summary.js                     unit tests only
//   node scripts/ci/coverage-summary.js --e2e <file>        add live-test coverage;
//                                                           repeat it for each e2e shard
//   node scripts/ci/coverage-summary.js --check <floors>    fail if an area dropped
//   node scripts/ci/coverage-summary.js --write <floors>    record today's numbers
//   node scripts/ci/coverage-summary.js --diff <base>       fail if under 80% of the
//                                                           lines changed since <base> ran
//
// Unit coverage comes from coverage/all/coverage-final.json (Vitest), plus the
// Angular component tests of the web app and its libraries, from
// coverage/web*/coverage-final.json (each web project's `test` target writes
// one; scripts/ci/test.sh runs them first). Live-test
// coverage (--e2e) is the API's and the web app's V8 coverage from
// scripts/ci/e2e.sh, the web app's measured in Chromium (#365). The two use
// different statement maps, so they are combined line by line: Vitest's
// executable lines are the denominator, and a line counts as covered when either
// run executed it.
'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');
const path = require('path');
const libCoverage = require('istanbul-lib-coverage');

function areaOf(file, root) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  // A web library is libs/web/<area>/<kind> (ADR 0058).
  const match = rel.match(/^libs\/web\/[^/]+\/[^/]+/) ?? rel.match(/^(apps|libs)\/[^/]+/);
  return match ? match[0] : 'other';
}

/** Web code, whose Angular component tests count as unit tests. */
const isWeb = (rel) => /^(apps\/web|libs\/web)\//.test(rel.split(path.sep).join('/'));

/** Lines a coverage map ran, by file; empty when there is no map. */
/** Live-test coverage from each e2e shard (#410) as one; null when there is none. */
function mergeE2e(jsons) {
  const present = jsons.filter(Boolean);
  if (!present.length) return null;
  const map = libCoverage.createCoverageMap({});
  for (const json of present) map.merge(json);
  return map.toJSON();
}

function linesRun(json) {
  if (!json) return () => ({});
  const map = libCoverage.createCoverageMap(json);
  const files = new Set(map.files());
  return (file) => (files.has(file) ? map.fileCoverageFor(file).getLineCoverage() : {});
}

/**
 * Lines Vitest considers executable, and which of them ran (unit and combined).
 * `webJson` is the Angular component tests' coverage: it counts as unit tests,
 * for web code only, the app's and its libraries' (it also runs the domain
 * code the web imports, which keeps its own tests).
 */
function tally(unitJson, e2eJson, root, webJson = null) {
  const unit = libCoverage.createCoverageMap(unitJson);
  const live = linesRun(e2eJson);
  const web = linesRun(webJson);
  const areas = new Map();
  for (const file of unit.files()) {
    const unitLines = unit.fileCoverageFor(file).getLineCoverage();
    const liveLines = live(file);
    const webLines = isWeb(path.relative(root, file)) ? web(file) : {};
    const entry = areas.get(areaOf(file, root)) ?? { total: 0, unit: 0, combined: 0 };
    for (const [line, hits] of Object.entries(unitLines)) {
      const ran = hits > 0 || (webLines[line] ?? 0) > 0;
      entry.total += 1;
      if (ran) entry.unit += 1;
      if (ran || (liveLines[line] ?? 0) > 0) entry.combined += 1;
    }
    areas.set(areaOf(file, root), entry);
  }
  return areas;
}

const pct = (covered, total) => (total === 0 ? 100 : (100 * covered) / total);
const fmt = (covered, total) => (total === 0 ? '—' : `${Math.floor(pct(covered, total))}%`);

function markdown(areas, withLive) {
  const rows = [...areas.entries()].sort((a, b) => b[1].total - a[1].total);
  const sum = rows.reduce(
    (acc, [, v]) => ({
      total: acc.total + v.total,
      unit: acc.unit + v.unit,
      combined: acc.combined + v.combined,
    }),
    { total: 0, unit: 0, combined: 0 },
  );
  const head = withLive
    ? ['| Area | Lines | Unit tests | Unit + live tests |', '|---|---|---|---|']
    : ['| Area | Lines | Covered |', '|---|---|---|'];
  const line = ([area, v]) =>
    withLive
      ? `| \`${area}\` | ${v.total} | ${fmt(v.unit, v.total)} | ${fmt(v.combined, v.total)} |`
      : `| \`${area}\` | ${v.total} | ${fmt(v.unit, v.total)} |`;
  const headline = withLive
    ? `**Unit tests: ${fmt(sum.unit, sum.total)} · unit + live tests: ${fmt(sum.combined, sum.total)} of ${sum.total} lines.** Live tests are the API process during the live HTTP and Playwright suites, and the web app in Chromium during the Playwright suite; unit tests include the web app's component tests.`
    : `**${fmt(sum.unit, sum.total)} of ${sum.total} lines.** The 80% gate covers the domain libraries only; this table shows everything, the web app's component tests included.`;
  return [
    '### Whole-codebase coverage (report only)',
    '',
    headline,
    '',
    ...head,
    ...rows.map(line),
    '',
  ].join('\n');
}

/** Lines added or changed per file, from `git diff -U0` output. */
function changedLines(diffText) {
  const files = new Map();
  let current = null;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+++ ')) {
      current = line === '+++ /dev/null' ? null : line.slice(6);
      if (current && !files.has(current)) files.set(current, new Set());
      continue;
    }
    const hunk = current && line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
    if (!hunk) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let n = start; n < start + count; n++) files.get(current).add(n);
  }
  return files;
}

/** Group sorted line numbers into [start, end] runs. */
function runs(lines) {
  const out = [];
  for (const n of lines) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}

const DIFF_GATE = 80;
const MAX_ANNOTATIONS = 10;

/**
 * Of the changed lines Vitest counts as executable, which ran in any test:
 * unit, the web app's component tests, or the live suites.
 */
function diffCoverage(changed, unitJson, e2eJson, root, webJson = null) {
  const unit = libCoverage.createCoverageMap(unitJson);
  const known = new Set(unit.files());
  const live = linesRun(e2eJson);
  const web = linesRun(webJson);
  const rows = [];
  for (const [rel, lines] of changed) {
    const file = path.join(root, rel);
    if (!known.has(file)) continue;
    const unitLines = unit.fileCoverageFor(file).getLineCoverage();
    const liveLines = live(file);
    const webLines = isWeb(rel) ? web(file) : {};
    const executable = [...lines].filter((n) => unitLines[n] !== undefined).sort((a, b) => a - b);
    if (executable.length === 0) continue;
    const missed = executable.filter(
      (n) => !(unitLines[n] > 0 || (webLines[n] ?? 0) > 0 || (liveLines[n] ?? 0) > 0),
    );
    rows.push({ file: rel, total: executable.length, missed });
  }
  const total = rows.reduce((t, r) => t + r.total, 0);
  const missed = rows.reduce((t, r) => t + r.missed.length, 0);
  return { rows, total, covered: total - missed };
}

function diffMarkdown({ rows, total, covered }) {
  if (total === 0) return '### Changed lines\n\nNo executable lines changed.\n';
  const pass = pct(covered, total) + 1e-9 >= DIFF_GATE;
  const lines = [
    '### Changed lines',
    '',
    `**${covered} of ${total} changed lines ran in a test (${fmt(covered, total)}); the gate is ${DIFF_GATE}%.** ${pass ? '' : 'Add tests for the lines below.'}`,
    '',
  ];
  const missing = rows.filter((r) => r.missed.length > 0);
  if (missing.length) {
    lines.push('| File | Changed | Not run |', '|---|---|---|');
    for (const r of missing) {
      const where = runs(r.missed)
        .map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`))
        .join(', ');
      lines.push(`| \`${r.file}\` | ${r.total} | ${where} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** GitHub annotations on the pull request's diff, one per run of missed lines. */
function annotations(rows) {
  const out = [];
  for (const r of rows)
    for (const [a, b] of runs(r.missed))
      out.push(`::warning file=${r.file},line=${a},endLine=${b}::No test runs this changed code.`);
  if (out.length > MAX_ANNOTATIONS) {
    const more = out.length - MAX_ANNOTATIONS;
    return [
      ...out.slice(0, MAX_ANNOTATIONS),
      `::notice::${more} more untested ranges are in the job summary.`,
    ];
  }
  return out;
}

/**
 * Ratchet: every area's unit coverage must stay at or above its recorded floor,
 * less `tolerance` points. Floors are CI's numbers; Angular's coverage reads a
 * little lower on some machines, so a local run allows one point (#378).
 */
function check(areas, floors, tolerance = 0) {
  const problems = [];
  for (const [area, floor] of Object.entries(floors)) {
    const v = areas.get(area);
    if (!v) continue;
    const now = pct(v.unit, v.total);
    if (now + tolerance + 1e-9 < floor)
      problems.push(`${area}: ${now.toFixed(1)}% is below its floor of ${floor}%`);
  }
  return problems;
}

/** Areas now at least two points above their floor, which the pull request can raise. */
function raisable(areas, floors) {
  return Object.entries(floors)
    .filter(
      ([area, floor]) =>
        areas.has(area) &&
        Math.floor(pct(areas.get(area).unit, areas.get(area).total)) >= floor + 2,
    )
    .map(([area]) => area);
}

function floorsFrom(areas) {
  const floors = {};
  for (const [area, v] of [...areas.entries()].sort())
    floors[area] = Math.floor(pct(v.unit, v.total));
  return floors;
}

function selfcheck() {
  const root = '/r';
  const statement = (line) => ({ start: { line, column: 0 }, end: { line, column: 5 } });
  const fileCov = (file, hits) => ({
    path: file,
    statementMap: Object.fromEntries(hits.map((_, i) => [String(i), statement(i + 1)])),
    s: Object.fromEntries(hits.map((h, i) => [String(i), h])),
    fnMap: {},
    f: {},
    branchMap: {},
    b: {},
  });
  const unit = {
    '/r/libs/a/src/x.ts': fileCov('/r/libs/a/src/x.ts', [1, 1, 0, 0]),
    '/r/apps/api/src/y.ts': fileCov('/r/apps/api/src/y.ts', [0, 0]),
  };
  unit['/r/apps/web/src/z.ts'] = fileCov('/r/apps/web/src/z.ts', [0, 0]);
  unit['/r/libs/web/p/ui/src/w.ts'] = fileCov('/r/libs/web/p/ui/src/w.ts', [0, 0]);
  const live = { '/r/apps/api/src/y.ts': fileCov('/r/apps/api/src/y.ts', [3, 0]) };
  const web = {
    '/r/apps/web/src/z.ts': fileCov('/r/apps/web/src/z.ts', [2, 0]),
    // A web library: its own area, and its component tests count.
    '/r/libs/web/p/ui/src/w.ts': fileCov('/r/libs/web/p/ui/src/w.ts', [1, 0]),
    // A library the web app imports: not counted from the web's tests.
    '/r/libs/a/src/x.ts': fileCov('/r/libs/a/src/x.ts', [1, 1, 1, 1]),
  };
  const areas = tally(unit, live, root, web);
  const webArea = areas.get('apps/web');
  const api = areas.get('apps/api');
  const a = areas.get('libs/a');
  const webLib = areas.get('libs/web/p/ui');
  const ok =
    webLib.total === 2 &&
    webLib.unit === 1 &&
    a.total === 4 &&
    a.unit === 2 &&
    webArea.total === 2 &&
    webArea.unit === 1 &&
    a.combined === 2 &&
    api.total === 2 &&
    api.unit === 0 &&
    api.combined === 1 &&
    markdown(areas, true).includes('| `apps/api` | 2 | 0% | 50% |') &&
    check(areas, { 'libs/a': 50 }).length === 0 &&
    check(areas, { 'libs/a': 51 }).length === 1 &&
    check(areas, { 'libs/a': 51 }, 1).length === 0 &&
    check(areas, { 'libs/a': 52 }, 1).length === 1 &&
    floorsFrom(areas)['libs/a'] === 50 &&
    raisable(areas, { 'libs/a': 48 }).length === 1 &&
    raisable(areas, { 'libs/a': 49 }).length === 0;
  const diff = [
    'diff --git a/libs/a/src/x.ts b/libs/a/src/x.ts',
    '--- a/libs/a/src/x.ts',
    '+++ b/libs/a/src/x.ts',
    '@@ -1,0 +2,3 @@',
    '@@ -9 +9 @@',
    '+++ b/apps/api/src/y.ts',
    '@@ -0,0 +1,2 @@',
    '--- a/gone.ts',
    '+++ /dev/null',
    '@@ -1,4 +0,0 @@',
  ].join('\n');
  const changed = changedLines(diff);
  const dc = diffCoverage(changed, unit, live, root, web);
  // x.ts: lines 2,3,4 executable (9 is not); 2 ran, 3 and 4 did not.
  // y.ts: line 1 ran live, line 2 did not.
  const diffOk =
    [...changed.get('libs/a/src/x.ts')].join() === '2,3,4,9' &&
    !changed.has('gone.ts') &&
    dc.total === 5 &&
    dc.covered === 2 &&
    diffMarkdown(dc).includes('| `libs/a/src/x.ts` | 3 | 3–4 |') &&
    annotations(dc.rows)[0] ===
      '::warning file=libs/a/src/x.ts,line=3,endLine=4::No test runs this changed code.' &&
    diffMarkdown({ rows: [], total: 0, covered: 0 }).includes('No executable lines') &&
    JSON.stringify(runs([1, 2, 3, 5, 7, 8])) === '[[1,3],[5,5],[7,8]]';
  // Two e2e shards, each running a different line of y.ts: both count.
  const shardA = { '/r/apps/api/src/y.ts': fileCov('/r/apps/api/src/y.ts', [3, 0]) };
  const shardB = { '/r/apps/api/src/y.ts': fileCov('/r/apps/api/src/y.ts', [0, 2]) };
  const merged = tally(unit, mergeE2e([shardA, null, shardB]), root, web).get('apps/api');
  const shardsOk = merged.combined === 2 && mergeE2e([null]) === null;
  if (!shardsOk) {
    console.error('coverage-summary selfcheck failed (e2e shards)', JSON.stringify(merged));
    process.exit(1);
  }
  if (!diffOk) {
    console.error('coverage-summary selfcheck failed (diff)', JSON.stringify(dc));
    process.exit(1);
  }
  if (!ok) {
    console.error('coverage-summary selfcheck failed', JSON.stringify([...areas]));
    process.exit(1);
  }
  console.log('coverage-summary selfcheck ok');
}

function main(argv) {
  if (argv[0] === 'selfcheck') return selfcheck();
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? null : argv[i + 1];
  };
  const root = process.cwd();
  const unitJson = JSON.parse(
    fs.readFileSync(path.join(root, 'coverage/all/coverage-final.json'), 'utf8'),
  );
  const e2eJson = mergeE2e(
    argv
      .flatMap((arg, i) => (arg === '--e2e' ? [argv[i + 1]] : []))
      .map((file) =>
        file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null,
      ),
  );
  const coverageDir = path.join(root, 'coverage');
  const webJson = mergeE2e(
    (fs.existsSync(coverageDir) ? fs.readdirSync(coverageDir) : [])
      .filter((dir) => dir === 'web' || dir.startsWith('web-'))
      .map((dir) => path.join(coverageDir, dir, 'coverage-final.json'))
      .filter((file) => fs.existsSync(file))
      .map((file) => JSON.parse(fs.readFileSync(file, 'utf8'))),
  );
  if (!webJson) {
    console.log(
      'No web component coverage (run scripts/ci/test.sh first); web code counts Vitest only.',
    );
  }
  const areas = tally(unitJson, e2eJson, root, webJson);

  const text = markdown(areas, Boolean(e2eJson));
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);

  const writePath = opt('--write');
  if (writePath) {
    fs.writeFileSync(writePath, JSON.stringify(floorsFrom(areas), null, 2) + '\n');
    console.log(`Wrote coverage floors to ${writePath}`);
  }
  const checkPath = opt('--check');
  if (checkPath) {
    const problems = check(
      areas,
      JSON.parse(fs.readFileSync(checkPath, 'utf8')),
      process.env.CI ? 0 : 1,
    );
    if (problems.length) {
      console.error('Coverage dropped below the recorded floor:');
      for (const p of problems) console.error(`  ${p}`);
      console.error(`Add tests, or (if the drop is intended) lower the floor in ${checkPath}.`);
      process.exit(1);
    }
    console.log('Coverage is at or above every recorded floor.');
    const up = raisable(areas, JSON.parse(fs.readFileSync(checkPath, 'utf8')));
    if (up.length)
      console.log(
        `Coverage rose in ${up.join(', ')}; raise the floor: node scripts/ci/coverage-summary.js --write ${checkPath}`,
      );
  }
  const base = opt('--diff');
  if (base) {
    const diffText = execFileSync(
      'git',
      ['diff', '-U0', '--no-color', base, 'HEAD', '--', '*.ts'],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const result = diffCoverage(changedLines(diffText), unitJson, e2eJson, root, webJson);
    const text = diffMarkdown(result);
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    if (process.env.GITHUB_ACTIONS === 'true')
      for (const a of annotations(result.rows)) console.log(a);
    if (result.total > 0 && pct(result.covered, result.total) + 1e-9 < DIFF_GATE) {
      console.error(
        `Changed-lines coverage is under ${DIFF_GATE}%; add tests for the lines listed above.`,
      );
      process.exit(1);
    }
  }
}

main(process.argv.slice(2));
