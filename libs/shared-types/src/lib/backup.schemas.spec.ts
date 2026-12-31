import { describe, expect, it } from 'vitest';
import {
  backupPhotoFile,
  backupPhotoType,
  dataUrlImage,
  propertyBackupSchema,
  propertyBackupV1Schema,
} from './backup.schemas';

/** An empty property's backup with one planting carrying this photo. */
function withPhoto(photo: string | null, version = 1) {
  return {
    format: 'hedgerow-property-backup',
    version,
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

describe('propertyBackupV1Schema', () => {
  it('takes a planting with an image as its photo, or none', () => {
    expect(propertyBackupV1Schema.safeParse(withPhoto('data:image/png;base64,AA')).success).toBe(
      true,
    );
    expect(propertyBackupV1Schema.safeParse(withPhoto(null)).success).toBe(true);
  });

  it('refuses a photo that is not an image', () => {
    const parsed = propertyBackupV1Schema.safeParse(withPhoto('javascript:alert(1)'));
    expect(parsed.error?.issues[0]).toMatchObject({
      path: ['plantings', 0, 'photo'],
      message: 'Photo must be an image',
    });
  });

  it('takes journal notes with base64 photos, and a file without a journal', () => {
    const note = { bedId: null, plantingId: null, writtenOn: '2026-05-01', note: 'Mulched.' };
    expect(
      propertyBackupV1Schema.safeParse({
        ...withPhoto(null),
        journal: [{ ...note, photos: ['/9j/'] }],
      }).success,
    ).toBe(true);
    const parsed = propertyBackupV1Schema.safeParse({
      ...withPhoto(null),
      journal: [{ ...note, photos: ['data:image/png;base64,AA'] }],
    });
    expect(parsed.error?.issues[0]).toMatchObject({ message: 'Photo must be base64' });
  });

  it('refuses another format or version', () => {
    expect(propertyBackupV1Schema.safeParse({ ...withPhoto(null), version: 2 }).success).toBe(
      false,
    );
  });
});

describe('propertyBackupSchema (version 2, an archive)', () => {
  it('names each photo by its file in the archive', () => {
    expect(propertyBackupSchema.safeParse(withPhoto('photos/plantings/0.gif', 2)).success).toBe(
      true,
    );
    const note = { bedId: null, plantingId: null, writtenOn: '2026-05-01', note: 'Mulched.' };
    const journal = (photo: string) => ({
      ...withPhoto(null, 2),
      journal: [{ ...note, photos: [photo] }],
    });
    expect(propertyBackupSchema.safeParse(journal('photos/journal/12.webp')).success).toBe(true);
    // A journal photo is a JPEG, PNG, or WebP; nothing names a file outside photos/.
    for (const bad of ['photos/journal/1.gif', '../photos/journal/1.jpg', '/9j/']) {
      expect(propertyBackupSchema.safeParse(journal(bad)).error?.issues[0]?.message).toBe(
        'Photo must be a file of the backup',
      );
    }
    expect(propertyBackupSchema.safeParse(withPhoto('data:image/png;base64,AA', 2)).success).toBe(
      false,
    );
  });
});

describe('backup photo files', () => {
  it('names a file for its type, and reads the type back', () => {
    expect(backupPhotoFile('journal', 3, 'image/jpeg')).toBe('photos/journal/3.jpg');
    expect(backupPhotoFile('plantings', 0, 'image/svg+xml')).toBe('photos/plantings/0.svg+xml');
    expect(backupPhotoType('photos/journal/3.jpg')).toBe('image/jpeg');
    expect(backupPhotoType('photos/plantings/0.gif')).toBe('image/gif');
  });

  it('reads an image data URL, base64 or not, and nothing else', () => {
    expect(dataUrlImage('data:image/gif;base64,R0lG')).toEqual({
      type: 'image/gif',
      bytes: new TextEncoder().encode('GIF'),
    });
    expect(dataUrlImage('data:image/svg+xml,%3Csvg%2F%3E')?.bytes).toEqual(
      new TextEncoder().encode('<svg/>'),
    );
    expect(dataUrlImage('data:text/html,hi')).toBeNull();
    expect(dataUrlImage('data:image/png;base64,@@@')).toBeNull();
    expect(dataUrlImage('data:image/svg+xml,%E0%A4%A')).toBeNull();
    expect(dataUrlImage('')).toBeNull();
  });
});
