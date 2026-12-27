import { describe, expect, it } from 'vitest';
import { propertyBackupSchema } from './backup.schemas';

/** An empty property's backup with one planting carrying this photo. */
function withPhoto(photo: string | null) {
  return {
    format: 'hedgerow-property-backup',
    version: 1,
    exportedAt: '2026-12-15T09:00:00.000Z',
    property: {
      name: 'Plot',
      notes: null,
      hardinessZone: null,
      lastFrost: null,
      firstFrost: null,
      lateLastFrost: null,
      earlyFirstFrost: null,
      monthlyMeanC: null,
      lengthInches: 240,
      widthInches: 120,
      place: null,
    },
    ...Object.fromEntries(
      [
        'seasons',
        'areas',
        'trays',
        'beds',
        'shapes',
        'harvests',
        'careEvents',
        'scoutEvents',
        'ignoredPests',
        'soilTests',
        'pests',
        'pestSightings',
        'companionPairs',
      ].map((part) => [part, []]),
    ),
    plantings: [
      {
        id: 'p1',
        plant: { varietyKey: 'dataset:kale', name: 'Kale' },
        bedId: null,
        trayId: null,
        plannedOn: null,
        plantedOn: null,
        harvestedOn: null,
        layoutXInches: null,
        layoutYInches: null,
        startMethod: 'direct_seed',
        indoorStartedOn: null,
        seasonYear: 2026,
        life: 'annual',
        note: null,
        photo,
        plantedYear: null,
        rootstock: null,
        yearsToFruit: null,
        spacingFeet: null,
        createdAt: '2026-04-01T09:00:00.000Z',
      },
    ],
  };
}

describe('propertyBackupSchema', () => {
  it('takes a planting with an image as its photo, or none', () => {
    expect(propertyBackupSchema.safeParse(withPhoto('data:image/png;base64,AA')).success).toBe(
      true,
    );
    expect(propertyBackupSchema.safeParse(withPhoto(null)).success).toBe(true);
  });

  it('refuses a photo that is not an image', () => {
    const parsed = propertyBackupSchema.safeParse(withPhoto('javascript:alert(1)'));
    expect(parsed.error?.issues[0]).toMatchObject({
      path: ['plantings', 0, 'photo'],
      message: 'Photo must be an image',
    });
  });

  it('takes journal notes with base64 photos, and a file without a journal', () => {
    const note = { bedId: null, plantingId: null, writtenOn: '2026-05-01', note: 'Mulched.' };
    expect(
      propertyBackupSchema.safeParse({
        ...withPhoto(null),
        journal: [{ ...note, photos: ['/9j/'] }],
      }).success,
    ).toBe(true);
    const parsed = propertyBackupSchema.safeParse({
      ...withPhoto(null),
      journal: [{ ...note, photos: ['data:image/png;base64,AA'] }],
    });
    expect(parsed.error?.issues[0]).toMatchObject({ message: 'Photo must be base64' });
  });

  it('refuses another format or version', () => {
    expect(propertyBackupSchema.safeParse({ ...withPhoto(null), version: 2 }).success).toBe(false);
  });
});
