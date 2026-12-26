import { describe, expect, test } from 'vitest';
import { API_ORIGIN, liveEnabled } from './live-http';

/** The API's own description, served with `API_DOCS=true`, as the e2e stack sets (ADR 0059). */
describe.skipIf(!liveEnabled)('API docs', () => {
  test('the bundled API serves its OpenAPI spec, request bodies included', async () => {
    const res = await fetch(`${API_ORIGIN}/api/openapi.json`);
    expect(res.status).toBe(200);
    const spec = (await res.json()) as {
      openapi: string;
      paths: Record<string, Record<string, { requestBody?: unknown }>>;
    };
    expect(spec.openapi).toMatch(/^3\./);
    // The body is found through decorator metadata, which only a build that
    // emits it gives (scripts/docker/build-api.mjs).
    expect(JSON.stringify(spec.paths['/api/gardens/{id}/pest-sightings']?.['post'])).toContain(
      'PestSightingCreate',
    );
  });

  test('Swagger UI loads at /api/docs with its assets', async () => {
    const page = await fetch(`${API_ORIGIN}/api/docs`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('swagger-ui');
    const bundle = await fetch(`${API_ORIGIN}/api/docs/swagger-ui-bundle.js`);
    expect(bundle.status).toBe(200);
  });
});
