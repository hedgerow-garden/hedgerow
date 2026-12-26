// Beds covered against a frost night (ADR 0032), against PGlite.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FrostCoverRepository } from './frost-cover-repository';
import {
  createTestDb,
  insertBed,
  insertProperty,
  insertUser,
  type TestDb,
} from '@hedgerow/database/testing';

let t: TestDb;
let covers: FrostCoverRepository;

beforeAll(async () => {
  t = await createTestDb();
  covers = new FrostCoverRepository(t.db);
});
afterAll(() => t.close());

describe('FrostCoverRepository (#315)', () => {
  it("lists a property's beds covered from a night on, once each, and takes a cover back", async () => {
    const owner = await insertUser(t.db);
    const garden = await insertProperty(t.db, owner.id);
    const other = await insertProperty(t.db, owner.id);
    const bed = await insertBed(t.db, garden.id);
    const elsewhere = await insertBed(t.db, other.id);
    await covers.cover(bed.id, '2026-11-17');
    await covers.cover(bed.id, '2026-11-18');
    await covers.cover(bed.id, '2026-11-18');
    await covers.cover(elsewhere.id, '2026-11-18');
    expect(await covers.listForGarden(garden.id, '2026-11-18')).toEqual([
      { bedId: bed.id, coveredOn: '2026-11-18' },
    ]);
    await covers.uncover(bed.id, '2026-11-18');
    expect(await covers.listForGarden(garden.id, '2026-11-18')).toEqual([]);
  });
});
