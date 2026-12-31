import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { z } from 'zod';
import { propertyBackupSchema, propertyBackupV1Schema } from '@hedgerow/shared-types';

/**
 * Schemas of what a file carries rather than a JSON body: a backup archive's
 * `backup.json`, and the version 1 backup file a restore still takes.
 */
const FILE_SCHEMAS = {
  PropertyBackup: propertyBackupSchema,
  PropertyBackupV1: propertyBackupV1Schema,
};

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
  const document = SwaggerModule.createDocument(app, config);
  document.components ??= {};
  document.components.schemas ??= {};
  for (const [name, schema] of Object.entries(FILE_SCHEMAS)) {
    const json = z.toJSONSchema(schema, { target: 'openapi-3.0' }) as {
      definitions?: Record<string, object>;
    };
    // A schema with an id comes back as a reference to its own definition.
    document.components.schemas[name] = json.definitions?.[name] ?? json;
  }
  return document;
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
