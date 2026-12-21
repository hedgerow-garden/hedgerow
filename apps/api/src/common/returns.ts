import { applyDecorators, SerializeOptions } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import type { ZodType } from 'zod';

/**
 * What a route answers with. The OpenAPI spec documents the schema, and
 * the response is parsed by it before it leaves, so a field the schema
 * does not name is dropped and a wrong shape fails as a 500 (ADR 0059).
 *
 * @param schema - The answer's schema; with `isArray`, the schema of one item.
 * @param options - `status` when it is not 200 (201 for a create); `isArray`
 *   when the answer is a list.
 */
export const Returns = (
  schema: ZodType,
  options: { status?: number; isArray?: boolean } = {},
): MethodDecorator =>
  applyDecorators(
    SerializeOptions({ schema }),
    ApiResponse({
      status: options.status ?? 200,
      standardSchema: schema,
      isArray: options.isArray,
    }),
  );
