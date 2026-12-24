import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Client } from 'pg';
import { afterEach, describe, expect, test } from 'vitest';
import { liveEnabled, waitUntil } from './live-http';

// The bundle the Docker image ships; scripts/ci/e2e.sh builds it.
const MAIN = 'dist/api-runtime/main.js';
const PORT = 3901;
const ORIGIN = `http://localhost:${PORT}`;
// Starting a second API slows the other live specs, so scripts/ci/e2e.sh runs
// these on their own after them.
const runnable =
  liveEnabled &&
  process.env['E2E_ALONE'] === '1' &&
  Boolean(process.env['DATABASE_URL']) &&
  existsSync(MAIN);

/** A second API from the shipped bundle, with everything it prints. */
async function startApi(env: NodeJS.ProcessEnv = {}) {
  const api = spawn(process.execPath, [MAIN], {
    env: { ...process.env, ...env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  started.push(api);
  let output = '';
  api.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  api.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const exited = new Promise<number>((resolve) => api.on('exit', () => resolve(Date.now())));
  // Each try gives up after 2 s: an API still starting can accept the
  // connection and not answer, and a fetch with no limit then waited past the
  // test's own timeout.
  await waitUntil(isHealthy, 60_000, 'second API did not start').catch((error: Error) => {
    throw new Error(`${error.message}; it printed:\n${output}`);
  });
  return { api, exited, output: () => output };
}

async function isHealthy(): Promise<boolean> {
  const res = await fetch(`${ORIGIN}/api/health`, { signal: AbortSignal.timeout(2_000) }).catch(
    () => null,
  );
  return res?.ok ?? false;
}

const started: ChildProcess[] = [];

describe.skipIf(!runnable)('the API process', () => {
  afterEach(() => {
    for (const api of started.splice(0)) {
      if (api.exitCode === null && api.signalCode === null) api.kill('SIGKILL');
    }
  });

  /**
   * Docker stops the API with SIGTERM and kills it 10 seconds later. The API
   * must finish on its own well before then, closing its database pool.
   */
  test('SIGTERM closes the database pool and exits', async () => {
    const { api, exited, output } = await startApi();
    const stoppedAt = Date.now();
    api.kill('SIGTERM');
    const tookMs = (await exited) - stoppedAt;
    expect(output()).toContain('database.pool_closed signal=SIGTERM');
    expect(tookMs).toBeLessThan(5_000);
  }, 90_000);

  test('answers again after Postgres terminates its database connections', async () => {
    const { api, output } = await startApi();
    // A health check just now leaves a client idle in the pool (for 10 s).
    expect(await isHealthy()).toBe(true);
    const admin = new Client({ connectionString: process.env['DATABASE_URL'] });
    await admin.connect();
    try {
      // pg_terminate_backend sits in the select list so it only runs on rows
      // that passed the filter; in WHERE, Postgres may call it on every row.
      const killed = await admin.query<{ terminated: boolean }>(
        `select pg_terminate_backend(pid) as terminated from pg_stat_activity
        where application_name = 'hedgerow-api' and pid <> pg_backend_pid()`,
      );
      expect(killed.rows.some((row) => row.terminated)).toBe(true);
    } finally {
      await admin.end();
    }
    // The idle client now emits 'error'. Without the pool's listener that
    // exits the process; with it, the pool says so and drops the client.
    await waitUntil(
      async () => output().includes('Idle client error'),
      10_000,
      'the pool did not report its lost client',
    );
    // Waited for, not read once: the pool may hold more than one idle client,
    // and the log line above can come from the first while a request still
    // draws a second that has not yet seen its connection close (#528's CI).
    await waitUntil(isHealthy, 10_000, 'the API did not answer again').catch((error: Error) => {
      throw new Error(`${error.message}; it printed:\n${output()}`);
    });
    expect(api.exitCode).toBeNull();
  }, 90_000);

  test('serves no API docs unless API_DOCS=true', async () => {
    await startApi({ API_DOCS: undefined, NODE_ENV: undefined });
    for (const path of ['/api/docs', '/api/openapi.json', '/api/openapi.yaml']) {
      expect((await fetch(`${ORIGIN}${path}`)).status, path).toBe(404);
    }
  }, 90_000);

  test('logs each request with its id, and a failed sign-in as a security event', async () => {
    const { output } = await startApi();
    const email = `log-check-${Date.now()}@example.com`;
    const res = await fetch(`${ORIGIN}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': 'live-check-1' },
      body: JSON.stringify({ email, password: 'not-the-password' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('x-request-id')).toBe('live-check-1');
    await waitUntil(async () => output().includes('id=live-check-1'), 5_000, 'no request line');
    expect(output()).toMatch(
      /request method=POST path=\/api\/auth\/login status=401 ms=\d+ id=live-check-1/,
    );
    expect(output()).toMatch(/security\.sign_in_failed account=[0-9a-f]{12} ip=\S+/);
    expect(output()).not.toContain(email);
    expect(output()).not.toContain('not-the-password');
  }, 90_000);
});
