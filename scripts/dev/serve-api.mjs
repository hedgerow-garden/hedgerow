// `nx serve api`: the runtime image's build (scripts/docker/build-api.mjs) in
// watch mode, with the API restarted on each rebuild. tsx, used before, drops
// decorator metadata as esbuild does, so the dev spec at /api/docs had no
// request bodies; this way development runs what production runs.
import { spawn } from 'node:child_process';
import { context } from 'esbuild';
import { apiBuildOptions } from '../docker/build-api.mjs';

const outdir = 'dist/api-dev';
const build = await context({
  ...apiBuildOptions,
  entryPoints: { main: apiBuildOptions.entryPoints.main },
  outdir,
  logLevel: 'warning',
});
await build.rebuild();
await build.watch();

const api = spawn(
  process.execPath,
  ['--enable-source-maps', `--watch-path=${outdir}`, `${outdir}/main.js`],
  // The API serves its docs only when asked (ADR 0059).
  { stdio: 'inherit', env: { ...process.env, API_DOCS: process.env.API_DOCS ?? 'true' } },
);
const stop = () => api.kill('SIGTERM');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', async (code) => {
  await build.dispose();
  process.exit(code ?? 0);
});
