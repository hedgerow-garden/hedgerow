import { describe, expect, it } from 'vitest';
import { JOURNAL_PHOTO, sampleBackup } from './backup-fixture';
import { restoreRows } from './restore-rows';

/** Ids n1, n2, … in the order they are asked for. */
function counter() {
  let n = 0;
  return () => `n${++n}`;
}

const both = new Map([
  ['dataset:kale', 'kale-id'],
  ['dataset:okra', 'okra-id'],
]);
const target = (plantIds = both) => ({
  ownerId: 'u1',
  name: 'Back garden (restored)',
  plantIds,
  newId: counter(),
});

describe('restoreRows', () => {
  it('gives every row a new id and follows each link to the new one', () => {
    const { rows, leftOut } = restoreRows(sampleBackup(), target());
    const ids = new Set([
      rows.garden.id,
      ...rows.areas.map((a) => a.id),
      ...rows.trays.map((x) => x.id),
      ...rows.beds.map((b) => b.id),
      ...rows.plantings.map((x) => x.id),
      ...rows.pests.map((x) => x.id),
    ]);
    expect(ids.size).toBe(8);
    for (const old of ['a1', 'a2', 't1', 'b1', 'p1', 'p2', 'x1']) expect(ids).not.toContain(old);

    const bed = rows.beds[0]!;
    const [kale, okra] = rows.plantings;
    expect(bed.areaId).toBe(rows.areas[0]!.id);
    expect(rows.trays[0]!.areaId).toBe(rows.areas[1]!.id);
    expect(kale).toMatchObject({ plantId: 'kale-id', bedId: bed.id, trayId: null });
    expect(okra).toMatchObject({ plantId: 'okra-id', bedId: null, trayId: rows.trays[0]!.id });
    expect(rows.harvests.map((h) => h.plantingId)).toEqual([kale!.id, okra!.id]);
    expect(rows.scoutEvents[0]!.bedId).toBe(bed.id);
    expect(rows.soilTests[0]).toMatchObject({ areaId: rows.areas[0]!.id, bedId: null });
    expect(rows.pestSightings[0]).toMatchObject({
      gardenId: rows.garden.id,
      bedId: bed.id,
      plantingId: okra!.id,
      gardenPestId: rows.pests[0]!.id,
    });
    expect(rows.companionPairs[0]).toMatchObject({ plantId: 'kale-id', otherPlantId: 'okra-id' });
    expect(leftOut).toEqual([]);
  });

  it('makes the property the restorer’s, under the name it was given', () => {
    const { rows } = restoreRows(sampleBackup(), target());
    expect(rows.garden).toMatchObject({
      ownerId: 'u1',
      name: 'Back garden (restored)',
      nameNormalized: 'back garden (restored)',
      lastFrostMonth: 4,
      lastFrostDay: 20,
      firstFrostMonth: null,
      latitude: 40,
      countryCode: 'US',
    });
    expect(rows.seasons[0]!.closedAt).toEqual(new Date('2026-11-30T00:00:00.000Z'));
  });

  it('keeps a property with no place without an address', () => {
    const backup = sampleBackup();
    backup.property.place = null;
    expect(restoreRows(backup, target()).rows.garden).toMatchObject({
      formattedAddress: null,
      latitude: null,
      placeId: null,
    });
  });

  it('leaves out a plant the catalog lacks, with its harvests, care, and pairs', () => {
    const { rows, leftOut } = restoreRows(sampleBackup(), target(new Map([['dataset:kale', 'k']])));
    expect(leftOut).toEqual(['Okra']);
    expect(rows.plantings).toHaveLength(1);
    expect(rows.harvests).toHaveLength(1);
    expect(rows.careEvents).toHaveLength(1);
    expect(rows.companionPairs).toEqual([]);
    // The sighting stays, as it would if the planting were deleted.
    expect(rows.pestSightings[0]!.plantingId).toBeNull();
  });

  it('names each plant left out once, A to Z', () => {
    const backup = sampleBackup();
    backup.plantings.push({ ...backup.plantings[1]!, id: 'p3' });
    expect(restoreRows(backup, target(new Map())).leftOut).toEqual(['Kale', 'Okra']);
  });

  it('refuses a file whose ids repeat', () => {
    const backup = sampleBackup();
    backup.beds.push({ ...backup.beds[0]!, name: 'South' });
    expect(() => restoreRows(backup, target())).toThrow('two beds share an id');
  });

  it('refuses a file that links to something it does not have', () => {
    const backup = sampleBackup();
    backup.harvests[0]!.plantingId = 'gone';
    expect(() => restoreRows(backup, target())).toThrow(
      'This backup is damaged: a harvest names a planting it does not have',
    );
  });

  it('refuses a soil test that belongs to both an area and a bed', () => {
    const backup = sampleBackup();
    backup.soilTests[0]!.bedId = 'b1';
    expect(() => restoreRows(backup, target())).toThrow(/soil test/);
  });

  it('restores journal notes in order, and says where each photo file goes', () => {
    const { rows, photos } = restoreRows(sampleBackup(), target());
    const [property, kale] = rows.journalEntries;
    expect(property).toMatchObject({ bedId: null, plantingId: null, authorId: null });
    expect(kale).toMatchObject({
      bedId: rows.beds[0]!.id,
      plantingId: rows.plantings[0]!.id,
      note: 'Kale up.',
    });
    expect(kale!.createdAt!.getTime()).toBeGreaterThan(property!.createdAt!.getTime());
    expect([...photos]).toEqual([[JOURNAL_PHOTO, { entryId: kale!.id }]]);
  });

  it('writes a planting without its photo, which comes as a file after the rows', () => {
    const backup = sampleBackup();
    backup.plantings[0]!.photo = 'photos/plantings/0.jpg';
    backup.plantings[1]!.photo = 'photos/plantings/1.gif';
    const { rows, photos } = restoreRows(backup, target(new Map([['dataset:kale', 'k']])));
    expect(rows.plantings[0]!.photo).toBeNull();
    expect(photos.get('photos/plantings/0.jpg')).toEqual({ plantingId: rows.plantings[0]!.id });
    // Okra is left out, and so is its photo when it arrives.
    expect(photos.get('photos/plantings/1.gif')).toEqual({ plantingId: null });
  });

  it('refuses a file that names one photo twice', () => {
    const backup = sampleBackup();
    backup.journal![0]!.photos = [JOURNAL_PHOTO];
    expect(() => restoreRows(backup, target())).toThrow('two photos share a file');
  });

  it('keeps a note about a planting left out, about no planting', () => {
    const { rows } = restoreRows(sampleBackup(), target(new Map([['dataset:okra', 'o']])));
    expect(rows.journalEntries[1]).toMatchObject({ plantingId: null, bedId: rows.beds[0]!.id });
  });

  it('restores a file made before the journal', () => {
    const backup = sampleBackup();
    delete backup.journal;
    expect(restoreRows(backup, target()).rows.journalEntries).toEqual([]);
  });

  it('refuses a sighting that names no pest', () => {
    const backup = sampleBackup();
    backup.pestSightings[0]!.pestId = null;
    expect(() => restoreRows(backup, target())).toThrow(/pest sighting/);
  });
});
