import 'reflect-metadata';
import { ModulesContainer, NestFactory } from '@nestjs/core';
import type { INestApplication, Type } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import type { OpenAPIObject } from '@nestjs/swagger';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from './app.module';
import { apiDocument } from './api-docs';

/**
 * Controllers whose answers have no schema yet. Each later pull request of
 * #408 converts a few areas and takes their controllers off this list; the
 * test fails while a listed controller is already fully described, so the
 * list only shrinks.
 */
const NOT_YET_DESCRIBED = new Set(['FavoritesController', 'PlantsController']);

/**
 * Bodies a service parses itself, documented with `@ApiBody`. A restore
 * answers with where a backup is damaged, which the validation pipe cannot.
 */
const PARSED_BY_SERVICE = new Set(['GardenRestoreController.restore']);

interface Operation {
  controller: string;
  route: string;
  responses: Record<string, { content?: unknown }>;
  requestBody?: { content: Record<string, { schema: unknown }> };
}

let app: INestApplication;
let document: OpenAPIObject;
let operations: Operation[];
/** `Controller.method` of each body or query read without a schema. */
let unparsedInputs: { controller: string; handler: string }[];

beforeAll(async () => {
  // Building the app reads the database URL but connects only on a query,
  // and nothing here queries.
  vi.stubEnv('DATABASE_URL', 'postgres://unused@127.0.0.1:1/unused');
  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  document = apiDocument(app);
  operations = Object.entries(document.paths).flatMap(([path, item]) =>
    Object.entries(item as Record<string, Operation & { operationId: string }>).map(
      ([method, op]) => ({
        ...op,
        controller: op.operationId.split('_')[0] ?? '',
        route: `${method.toUpperCase()} ${path}`,
      }),
    ),
  );
  const controllers = [...app.get(ModulesContainer).values()].flatMap((module) =>
    [...module.controllers.values()].map((wrapper) => wrapper.metatype as Type),
  );
  unparsedInputs = controllers.flatMap((controller) =>
    Object.getOwnPropertyNames(controller.prototype)
      .filter((handler) => {
        const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, handler) ??
          {}) as Record<string, { data?: unknown; schema?: unknown }>;
        return Object.entries(args).some(
          ([key, arg]) =>
            [`${RouteParamtypes.BODY}`, `${RouteParamtypes.QUERY}`].includes(
              key.split(':')[0] ?? '',
            ) &&
            // A single named query value (`@Query('bedId')`) is a parameter, not a body.
            !(key.startsWith(`${RouteParamtypes.QUERY}:`) && arg.data !== undefined) &&
            !arg.schema,
        );
      })
      .map((handler) => ({ controller: controller.name, handler })),
  );
});

afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

/** Whether an operation says what it answers: a schema, or no content (204). */
function isDescribed(op: Operation): boolean {
  return Object.entries(op.responses).some(
    ([status, response]) => status === '204' || (status.startsWith('2') && !!response.content),
  );
}

describe('the OpenAPI document', () => {
  it('describes the answer of every route outside the controllers not yet converted', () => {
    const undescribed = operations
      .filter((op) => !NOT_YET_DESCRIBED.has(op.controller) && !isDescribed(op))
      .map((op) => op.route);
    expect(undescribed).toEqual([]);
  });

  it('parses every body and query with a schema outside the controllers not yet converted', () => {
    const unparsed = unparsedInputs
      .filter(({ controller }) => !NOT_YET_DESCRIBED.has(controller))
      .map(({ controller, handler }) => `${controller}.${handler}`)
      .filter((name) => !PARSED_BY_SERVICE.has(name));
    expect(unparsed).toEqual([]);
  });

  it('lists only controllers that still have a route to describe', () => {
    const stillPending = new Set([
      ...operations.filter((op) => !isDescribed(op)).map((op) => op.controller),
      ...unparsedInputs.map(({ controller }) => controller),
    ]);
    expect([...NOT_YET_DESCRIBED].filter((name) => !stillPending.has(name))).toEqual([]);
  });

  it('documents a body from the schema that checks it, and a list answer as an array', () => {
    const record = document.paths['/api/gardens/{id}/pest-sightings']?.post;
    expect(JSON.stringify(record?.requestBody)).toContain('PestSightingCreate');
    const list = document.paths['/api/gardens/{id}/pest-sightings']?.get?.responses['200'];
    expect(JSON.stringify(list)).toMatch(/"type":"array".*PestSighting/);
    expect(document.components?.schemas).toHaveProperty('PestSighting');
  });

  it('documents a body parsed by its service with a schema the document defines', () => {
    const restore = document.paths['/api/gardens/restore']?.post;
    expect(JSON.stringify(restore?.requestBody)).toContain('#/components/schemas/PropertyBackup');
    expect(document.components?.schemas).toHaveProperty('PropertyBackup');
  });
});
