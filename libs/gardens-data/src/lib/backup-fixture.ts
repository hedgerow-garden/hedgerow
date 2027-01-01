import type { PropertyBackupDto } from '@hedgerow/shared-types';
import type { ArchiveFile } from './backup-archive';

/** The first bytes of a JPEG: enough for a restore to know it as one. */
export const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

/** The sample backup's journal photo, as its archive holds it. */
export const JOURNAL_PHOTO = 'photos/journal/0.jpg';

/** Files as an archive gives them after its `backup.json`. */
export async function* archived(files: Record<string, Uint8Array>): AsyncGenerator<ArchiveFile> {
  for (const [name, bytes] of Object.entries(files)) yield { name, bytes };
}

/**
 * A backup with one of each part, linked by the ids a file carries, for tests:
 * kale in a bed with a harvest, a care event and a sighting; okra in a tray;
 * a journal note on the property, and one on the kale with a photo; a seed
 * packet of okra; the kale is the property's own variety of it.
 */
export function sampleBackup(): PropertyBackupDto {
  const planting = {
    bedId: null,
    trayId: null,
    plannedOn: null,
    plantedOn: '2026-04-01',
    harvestedOn: null,
    layoutXInches: null,
    layoutYInches: null,
    startMethod: 'direct_seed' as const,
    indoorStartedOn: null,
    seasonYear: 2026,
    life: 'annual' as const,
    note: null,
    photo: null,
    plantedYear: null,
    rootstock: null,
    yearsToFruit: null,
    spacingFeet: null,
    createdAt: '2026-04-01T09:00:00.000Z',
  };
  return {
    format: 'hedgerow-property-backup',
    version: 2,
    exportedAt: '2026-12-15T09:00:00.000Z',
    property: {
      name: 'Back garden',
      notes: 'Clay soil',
      hardinessZone: 7,
      lastFrost: { month: 4, day: 20 },
      firstFrost: null,
      lateLastFrost: null,
      earlyFirstFrost: null,
      monthlyMeanC: null,
      lengthInches: 240,
      widthInches: 120,
      place: {
        formattedAddress: '1 Main St',
        latitude: 40,
        longitude: -75,
        placeId: 'p1',
        countryCode: 'US',
      },
    },
    seasons: [{ year: 2026, status: 'closed', closedAt: '2026-11-30T00:00:00.000Z' }],
    areas: [
      { id: 'a1', name: 'Veg', kind: 'vegetable' },
      { id: 'a2', name: 'Glass', kind: 'greenhouse' },
    ],
    trays: [{ id: 't1', areaId: 'a2', name: 'Tray 1' }],
    beds: [
      {
        id: 'b1',
        areaId: 'a1',
        name: 'North',
        originXInches: 0,
        originYInches: 0,
        lengthInches: 96,
        widthInches: 48,
        orientation: 0,
        sun: 'full',
        site: 'raised',
        station: null,
        mulch: 'none',
      },
    ],
    shapes: [
      { name: 'Shed', originXInches: 120, originYInches: 0, lengthInches: 48, widthInches: 48 },
    ],
    plantings: [
      {
        ...planting,
        id: 'p1',
        plant: { varietyKey: 'dataset:kale', name: 'Kale' },
        varietyId: 'v1',
        bedId: 'b1',
      },
      {
        ...planting,
        id: 'p2',
        plant: { varietyKey: 'dataset:okra', name: 'Okra' },
        varietyId: null,
        trayId: 't1',
      },
    ],
    harvests: [
      { plantingId: 'p1', harvestedOn: '2026-06-01', grams: 300, count: null },
      { plantingId: 'p2', harvestedOn: '2026-08-01', grams: null, count: 4 },
    ],
    careEvents: [
      { plantingId: 'p1', kind: 'water', occurrenceOn: '2026-05-01', action: 'completed' },
      { plantingId: 'p2', kind: 'water', occurrenceOn: '2026-05-01', action: 'dismissed' },
    ],
    scoutEvents: [{ bedId: 'b1', occurrenceOn: '2026-05-04', action: 'completed' }],
    ignoredPests: ['aphids'],
    soilTests: [
      {
        areaId: 'a1',
        bedId: null,
        testedOn: '2026-03-01',
        lab: null,
        ph: 6.5,
        organicMatterPct: null,
        nitrogen: null,
        phosphorus: null,
        potassium: null,
        recommendations: null,
      },
    ],
    pests: [{ id: 'x1', name: 'Rabbits', crops: ['kale'] }],
    pestSightings: [
      {
        bedId: 'b1',
        plantingId: 'p2',
        catalogPestId: null,
        pestId: 'x1',
        seenOn: '2026-05-10',
        severity: 'few',
        note: null,
      },
    ],
    companionPairs: [
      {
        plant: { varietyKey: 'dataset:kale', name: 'Kale' },
        otherPlant: { varietyKey: 'dataset:okra', name: 'Okra' },
        kind: 'helps',
        reason: 'Shade.',
      },
    ],
    journal: [
      {
        bedId: null,
        plantingId: null,
        writtenOn: '2026-03-01',
        note: 'Dug in compost.',
        photos: [],
      },
      {
        bedId: 'b1',
        plantingId: 'p1',
        writtenOn: '2026-05-02',
        note: 'Kale up.',
        photos: [JOURNAL_PHOTO],
      },
    ],
    varieties: [
      {
        id: 'v1',
        plant: { varietyKey: 'dataset:kale', name: 'Kale' },
        name: "Gran's Curly",
        note: 'Saved since 1950',
        daysToMaturity: 60,
      },
    ],
    seedPackets: [
      {
        plant: { varietyKey: 'dataset:okra', name: 'Okra' },
        varietyId: null,
        packedForYear: 2026,
        grams: 4.5,
        seeds: null,
        note: 'From the seed swap',
      },
    ],
  };
}
