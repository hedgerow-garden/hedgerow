import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './libs/database/src/lib/schema.ts',
  out: './libs/database/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env['DATABASE_URL'] ??
      'postgresql://open_garden:open_garden@localhost:5432/open_garden',
  },
});
