import { StandardSchemaValidationPipe } from '@nestjs/common';
import { domainError } from '@hedgerow/shared-types';

/**
 * Parses a body or query that names its schema (`@Body({ schema })`). The
 * first problem answers as a 400 validation error, in the schema's words
 * (ADR 0059).
 */
export function schemaValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      domainError('VALIDATION_ERROR', issues[0]?.message ?? 'Invalid request'),
  });
}
