import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

/** Builds the OpenAPI description of every route from its schemas (ADR 0059). */
export function apiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Hedgerow API')
    .setDescription(
      'The REST API behind the Hedgerow web app. Sign in through `POST /api/auth/login`; ' +
        'the session cookie it sets authorizes the other routes.',
    )
    .addCookieAuth('og_session')
    .build();
  return SwaggerModule.createDocument(app, config);
}

/**
 * Serves the spec at `/api/openapi.json` and Swagger UI at `/api/docs`.
 * Only with `API_DOCS=true`: an API does not advertise its routes unless asked.
 */
export function mountApiDocs(app: INestApplication): void {
  SwaggerModule.setup('docs', app, () => apiDocument(app), {
    useGlobalPrefix: true,
    jsonDocumentUrl: 'openapi.json',
    yamlDocumentUrl: 'openapi.yaml',
  });
}
