import { Client } from 'pg';

/**
 * A client for the database the e2e stack uses. Not DATABASE_URL: Nx loads
 * .env into every task, and there it names the Docker app's own database.
 */
export function e2eDatabase(): Client {
  return new Client({
    connectionString:
      process.env['E2E_DATABASE_URL'] ??
      'postgresql://open_garden:open_garden@localhost:5432/open_garden_e2e',
  });
}
