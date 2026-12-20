#!/usr/bin/env node
// Convert live-test coverage into an Istanbul coverage map for the TypeScript
// sources, using the bundles' source maps. Writes coverage/e2e/coverage-final.json.
//
// - The API's V8 coverage from an e2e run (NODE_V8_COVERAGE).
// - With a third argument, the web app's: what each Playwright page ran in
//   Chromium (apps/web-e2e/src/browser-coverage.ts), one file per page (#365).
//   Each script and its source map are fetched from the running web server.
//
// usage: node scripts/ci/coverage-e2e.mjs [v8-dir] [out-file] [web-dir]
//        node scripts/ci/coverage-e2e.mjs selfcheck
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import libCoverage from 'istanbul-lib-coverage';
import v8toIstanbul from 'v8-to-istanbul';

const root = process.cwd();

/**
 * Only our own TypeScript sources count; bundled npm packages do not. Web
 * libraries sit one folder deeper, in libs/web/<area>/<kind> (ADR 0058).
 */
export function isProjectSource(file, base = root) {
  const rel = path.relative(base, file).split(path.sep).join('/');
  return /^(apps|libs)\/(web\/[^/]+\/)?[^/]+\/src\/.+\.ts$/.test(rel) && !rel.endsWith('.spec.ts');
}

function readJsonFiles(dir) {
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  return names.map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
}

/** Converts a bundle's coverage, keeping only project sources. */
function mergeProjectSources(map, converted, base) {
  for (const [file, data] of Object.entries(converted)) {
    if (isProjectSource(file, base)) map.merge({ [file]: data });
  }
}

async function convertApi(map, v8Dir) {
  const files = readJsonFiles(v8Dir);
  if (files.length === 0) throw new Error(`No V8 coverage files in ${v8Dir}`);
  for (const { result } of files) {
    for (const script of result) {
      if (!script.url.startsWith('file://')) continue;
      const scriptPath = fileURLToPath(script.url);
      // The API runs from dist/api-runtime/*.js with source maps next to it.
      if (!scriptPath.includes(`${path.sep}dist${path.sep}api-runtime${path.sep}`)) continue;
      // Convert the whole bundle, then keep only project sources. (v8-to-istanbul's
      // own excludePath callback drops function ranges for source-mapped bundles,
      // which reports every line as covered.)
      const converter = v8toIstanbul(scriptPath, 0);
      await converter.load();
      converter.applyCoverage(script.functions);
      mergeProjectSources(map, converter.toIstanbul(), root);
    }
  }
}

/**
 * The web app's coverage: every page's runs of each script, as one. A line ran
 * when any page ran it.
 *
 * v8-to-istanbul sets a line's count from each run rather than adding to it, and
 * V8 leaves out blocks whose count equals their function's, so runs cannot be
 * merged as ranges. Each script is loaded once (its source map is the slow part);
 * each distinct run is applied to fresh line counts, and the lines any run
 * reached are kept.
 *
 * ponytail: relies on v8-to-istanbul's covSources[].source.lines[].count
 * (v9); the selfcheck fails if that changes. Lines the bundler dropped keep
 * v8-to-istanbul's default of covered, as for the API.
 *
 * @param pages - each page's scripts: `{ url, functions: [[start, end, count], …][] }[]`
 * @param fetchText - the script or source map at a URL, or null when missing
 * @param base - the repository root that source paths resolve against
 */
export async function convertWeb(map, pages, fetchText, base = root) {
  const runsByUrl = new Map();
  for (const page of pages) {
    for (const { url, functions } of page) {
      const runs = runsByUrl.get(url) ?? new Set();
      runs.add(JSON.stringify(functions));
      runsByUrl.set(url, runs);
    }
  }
  let files = 0;
  for (const [url, runs] of runsByUrl) {
    const [source, sourceMap] = await Promise.all([fetchText(url), fetchText(`${url}.map`)]);
    if (source === null || sourceMap === null) continue;
    // Sources are named relative to the build's output folder (`../apps/web/…`),
    // so the script is placed one folder below the repository root.
    const scriptPath = path.join(base, 'dist', path.basename(new URL(url).pathname));
    const converter = v8toIstanbul(scriptPath, 0, {
      source,
      sourceMap: { sourcemap: JSON.parse(sourceMap) },
    });
    await converter.load();
    const ran = converter.covSources.map(({ source: s }) => new Uint8Array(s.lines.length));
    for (const run of runs) {
      for (const { source: s } of converter.covSources) for (const line of s.lines) line.count = 1;
      converter.branches = {};
      converter.functions = {};
      converter.applyCoverage(
        JSON.parse(run).map((ranges) => ({
          functionName: '',
          isBlockCoverage: true,
          ranges: ranges.map(([startOffset, endOffset, count]) => ({
            startOffset,
            endOffset,
            count,
          })),
        })),
      );
      converter.covSources.forEach(({ source: s }, i) =>
        s.lines.forEach((line, j) => {
          if (line.count > 0) ran[i][j] = 1;
        }),
      );
    }
    converter.covSources.forEach(({ source: s }, i) =>
      s.lines.forEach((line, j) => (line.count = ran[i][j])),
    );
    converter.branches = {};
    converter.functions = {};
    const before = map.files().length;
    mergeProjectSources(map, converter.toIstanbul(), base);
    files += map.files().length - before;
  }
  return files;
}

async function fetchFromServer(url) {
  const res = await fetch(url);
  return res.ok ? res.text() : null;
}

async function convert(v8Dir, outFile, webDir) {
  const map = libCoverage.createCoverageMap({});
  await convertApi(map, v8Dir);
  if (webDir) {
    const pages = readJsonFiles(webDir);
    const files = await convertWeb(map, pages, fetchFromServer);
    console.log(`e2e web coverage: ${pages.length} pages, ${files} new source files`);
    // Pages ran, so their scripts must map to our sources; none means the
    // source maps were missing or named sources differently.
    if (pages.length > 0 && files === 0)
      throw new Error('No web app sources in the browser coverage');
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(map.toJSON()));
  const totals = map.getCoverageSummary().toJSON().lines;
  console.log(
    `e2e coverage: ${totals.pct}% of ${totals.total} lines in ${map.files().length} files -> ${path.relative(root, outFile)}`,
  );
}

function fail(what) {
  console.error('coverage-e2e selfcheck failed:', what);
  process.exit(1);
}

async function selfcheck() {
  const base = '/r';
  const cases = [
    [true, '/r/apps/api/src/main.ts'],
    [true, '/r/libs/auth/src/lib/auth-service.ts'],
    [false, '/r/libs/auth/src/lib/auth-service.spec.ts'],
    [true, '/r/libs/web/planner/feature/src/lib/garden-plan-canvas.ts'],
    [false, '/r/libs/web/planner/feature/src/lib/plan-viewport.spec.ts'],
    [false, '/r/node_modules/@nestjs/core/index.js'],
    [false, '/r/apps/api-e2e/README.md'],
  ];
  for (const [expected, file] of cases) {
    if (isProjectSource(file, base) !== expected) fail(file);
  }

  // A bundle of two sources, a.ts on its first line and b.ts on its second.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-e2e-'));
  const served = {
    'http://x/main.js': 'a();\nb();\n',
    'http://x/main.js.map': JSON.stringify({
      version: 3,
      sources: ['../apps/web/src/a.ts', '../apps/web/src/b.ts'],
      sourcesContent: ['a();\n', 'b();\n'],
      names: [],
      mappings: 'AAAA;ACAA',
    }),
  };
  const fetchText = async (url) => served[url] ?? null;
  const onlyA = [
    {
      url: 'http://x/main.js',
      functions: [
        [
          [0, 10, 1],
          [5, 9, 0],
        ],
      ],
    },
  ];
  const onlyB = [
    {
      url: 'http://x/main.js',
      functions: [
        [
          [0, 10, 1],
          [0, 4, 0],
        ],
      ],
    },
  ];
  const linesRan = async (pages) => {
    const map = libCoverage.createCoverageMap({});
    await convertWeb(map, pages, fetchText, tmp);
    const line1 = (file) => map.fileCoverageFor(path.join(tmp, file)).getLineCoverage()[1];
    return [line1('apps/web/src/a.ts'), line1('apps/web/src/b.ts')].join();
  };
  if ((await linesRan([onlyA])) !== '1,0') fail('one page');
  // b ran on the second page only: a stale count from the first would hide it.
  if ((await linesRan([onlyA, onlyB])) !== '1,1') fail('two pages');
  fs.rmSync(tmp, { recursive: true });
  console.log('coverage-e2e selfcheck ok');
}

if (process.argv[2] === 'selfcheck') await selfcheck();
else
  await convert(
    path.resolve(process.argv[2] ?? 'coverage/e2e/v8'),
    path.resolve(process.argv[3] ?? 'coverage/e2e/coverage-final.json'),
    process.argv[4] && path.resolve(process.argv[4]),
  );
