import { describe, expect, it } from 'vitest';
import { journalEntryCreateSchema, journalEntryPatchSchema } from './journal';

describe('journal schemas (#305)', () => {
  it('trims a note and refuses an empty one', () => {
    expect(
      journalEntryCreateSchema.parse({ writtenOn: '2026-06-03', note: ' Mulched. ' }).note,
    ).toBe('Mulched.');
    const empty = journalEntryCreateSchema.safeParse({ writtenOn: '2026-06-03', note: '  ' });
    expect(empty.error?.issues[0]?.message).toBe('Write a note');
  });

  it('takes a change of any one field, and refuses a change of none', () => {
    expect(journalEntryPatchSchema.safeParse({ bedId: null }).success).toBe(true);
    expect(journalEntryPatchSchema.safeParse({}).error?.issues[0]?.message).toBe(
      'Nothing to change',
    );
  });
});
