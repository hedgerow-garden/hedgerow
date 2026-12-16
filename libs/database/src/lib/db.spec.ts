import { afterEach, expect, test, vi } from 'vitest';
import type { Pool } from 'pg';
import { createDb, returnedRow } from './db';

let pool: Pool | undefined;

afterEach(async () => {
  await pool?.end();
  pool = undefined;
  vi.restoreAllMocks();
});

test('a pool error goes to the handler instead of crashing the process', () => {
  const onPoolError = vi.fn();
  ({ pool } = createDb('postgresql://nobody@127.0.0.1:1/none', { onPoolError }));
  const error = new Error('Connection terminated unexpectedly');

  // Without a listener, emitting 'error' throws (Node's unhandled error event).
  expect(() => pool!.emit('error', error)).not.toThrow();
  expect(onPoolError).toHaveBeenCalledWith(error);
});

test('the default handler logs the error', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  ({ pool } = createDb('postgresql://nobody@127.0.0.1:1/none'));

  expect(() => pool!.emit('error', new Error('server closed the connection'))).not.toThrow();
  expect(log).toHaveBeenCalledWith(expect.stringContaining('server closed the connection'));
});

test('passes a statement timeout to the pool when asked', () => {
  ({ pool } = createDb('postgresql://nobody@127.0.0.1:1/none', { statementTimeoutMs: 30_000 }));
  expect(
    (pool as unknown as { options: { statement_timeout?: number } }).options.statement_timeout,
  ).toBe(30_000);
});

test('returnedRow gives the row a write returned, and refuses none', () => {
  expect(returnedRow([{ id: 'a' }])).toEqual({ id: 'a' });
  expect(() => returnedRow([])).toThrow('The database returned no row for a write');
});
