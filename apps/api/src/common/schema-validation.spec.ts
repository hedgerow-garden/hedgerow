import { describe, expect, it } from 'vitest';
import { gardenPestInputSchema, pestSightingPatchSchema } from '@hedgerow/shared-types';
import { schemaValidationPipe } from './schema-validation';

const pipe = schemaValidationPipe();

describe('schemaValidationPipe', () => {
  it('passes on the parsed body, trimmed as the schema says', async () => {
    await expect(
      pipe.transform(
        { name: ' Earwigs ', crops: ['kale'] },
        { type: 'body', schema: gardenPestInputSchema },
      ),
    ).resolves.toEqual({ name: 'Earwigs', crops: ['kale'] });
  });

  it("answers the first problem as a validation error in the schema's words", async () => {
    await expect(
      pipe.transform(
        { name: 'Earwigs', crops: [] },
        { type: 'body', schema: gardenPestInputSchema },
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Choose at least one crop it attacks',
    });
    await expect(
      pipe.transform({}, { type: 'body', schema: pestSightingPatchSchema }),
    ).rejects.toMatchObject({ message: 'Nothing to change' });
  });

  it('leaves a parameter without a schema as it came', async () => {
    await expect(pipe.transform('north', { type: 'param' })).resolves.toBe('north');
  });
});
