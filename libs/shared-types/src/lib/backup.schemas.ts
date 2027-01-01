import { z } from 'zod';
import { AREA_KINDS } from './placement';
import { isoDate } from './planting.schemas';
import { PEST_SEVERITIES, type PestSeverity } from './pest-sightings';
import { JOURNAL_PHOTO_MAX_BYTES, JOURNAL_PHOTOS_PER_ENTRY } from './journal';

/** An id inside a backup: it only links one part of the file to another. */
const ref = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(120);
const text = (max: number) => z.string().max(max).nullable();
const inches = z.number().int().min(-100_000).max(100_000);
const monthDay = z
  .object({ month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31) })
  .nullable();
const year = z.number().int().min(1900).max(2500);

/** A catalog plant, named the way every install's catalog names it. */
const plantRef = z.object({
  varietyKey: z.string().min(1).max(200),
  name: z.string().max(240),
});

/** The largest planting photo, in bytes: its data URL is at most 400,000 characters. */
export const PLANTING_PHOTO_MAX_BYTES = 300_000;

/** The entry of a backup archive that holds the property; it comes first. */
export const BACKUP_ARCHIVE_PROPERTY = 'backup.json';

/**
 * A photo's file in a backup archive. A journal photo is a JPEG, PNG, or
 * WebP; a planting's photo is any image the browser read, named for its
 * type (`gif` for `image/gif`, `jpg` for `image/jpeg`).
 */
const photoFile = (of: 'journal' | 'plantings') =>
  z
    .string()
    .regex(
      of === 'journal'
        ? /^photos\/journal\/\d{1,6}\.(?:jpg|png|webp)$/
        : /^photos\/plantings\/\d{1,6}\.[a-z0-9][a-z0-9.+-]{0,19}$/,
      'Photo must be a file of the backup',
    );

/**
 * Everything a member sees of a property, with links between its parts by
 * the ids it had. Members are not in it. Sizes are bounded so a file cannot
 * be made to exhaust the server. The versions differ only in how a photo is
 * written.
 */
function backupSchema<const V extends number>(
  version: V,
  photos: { planting: z.ZodType<string>; journal: z.ZodType<string> },
) {
  return z.object({
    format: z.literal('hedgerow-property-backup'),
    version: z.literal(version),
    exportedAt: z.string().max(40),
    property: z.object({
      name,
      notes: text(4000),
      hardinessZone: z.number().int().min(1).max(13).nullable(),
      lastFrost: monthDay,
      firstFrost: monthDay,
      lateLastFrost: monthDay,
      earlyFirstFrost: monthDay,
      monthlyMeanC: z.array(z.number().min(-90).max(70)).length(12).nullable(),
      lengthInches: z.number().int().min(6).max(2400),
      widthInches: z.number().int().min(6).max(2400),
      place: z
        .object({
          formattedAddress: text(300),
          latitude: z.number().min(-90).max(90).nullable(),
          longitude: z.number().min(-180).max(180).nullable(),
          placeId: text(300),
          countryCode: text(2),
        })
        .nullable(),
    }),
    seasons: z
      .array(
        z.object({
          year,
          status: z.enum(['open', 'closed']),
          closedAt: z.string().max(40).nullable(),
        }),
      )
      .max(500),
    areas: z.array(z.object({ id: ref, name, kind: z.enum(AREA_KINDS) })).max(200),
    trays: z.array(z.object({ id: ref, areaId: ref, name })).max(1000),
    beds: z
      .array(
        z.object({
          id: ref,
          areaId: ref,
          name,
          originXInches: inches.nullable(),
          originYInches: inches.nullable(),
          lengthInches: inches.nullable(),
          widthInches: inches.nullable(),
          orientation: z.number().int().min(0).max(359),
          sun: text(20),
          site: z.string().max(20),
          station: text(20),
          mulch: z.string().max(40),
        }),
      )
      .max(5000),
    shapes: z
      .array(
        z.object({
          name,
          originXInches: inches,
          originYInches: inches,
          lengthInches: inches,
          widthInches: inches,
        }),
      )
      .max(1000),
    plantings: z
      .array(
        z.object({
          id: ref,
          plant: plantRef,
          /** The property's own variety (#308). Not in files made before them. */
          varietyId: ref.nullable().optional(),
          bedId: ref.nullable(),
          trayId: ref.nullable(),
          plannedOn: isoDate.nullable(),
          plantedOn: isoDate.nullable(),
          harvestedOn: isoDate.nullable(),
          layoutXInches: inches.nullable(),
          layoutYInches: inches.nullable(),
          startMethod: z.enum(['direct_seed', 'transplant']),
          indoorStartedOn: isoDate.nullable(),
          seasonYear: year,
          life: z.enum(['annual', 'perennial', 'tree']),
          note: text(2000),
          photo: photos.planting.nullable(),
          plantedYear: year.nullable(),
          rootstock: text(120),
          yearsToFruit: z.number().int().min(0).max(100).nullable(),
          spacingFeet: z.number().int().min(1).max(200).nullable(),
          createdAt: z.string().max(40),
        }),
      )
      .max(20_000),
    harvests: z
      .array(
        z.object({
          plantingId: ref,
          harvestedOn: isoDate,
          grams: z.number().int().min(0).nullable(),
          count: z.number().int().min(0).nullable(),
        }),
      )
      .max(100_000),
    careEvents: z
      .array(
        z.object({
          plantingId: ref,
          kind: z.enum(['water', 'fertilize', 'harvest', 'sow']),
          occurrenceOn: isoDate,
          action: z.enum(['completed', 'dismissed']),
        }),
      )
      .max(200_000),
    scoutEvents: z
      .array(
        z.object({
          bedId: ref,
          occurrenceOn: isoDate,
          action: z.enum(['completed', 'dismissed']),
        }),
      )
      .max(50_000),
    ignoredPests: z.array(z.string().min(1).max(80)).max(1000),
    soilTests: z
      .array(
        z.object({
          areaId: ref.nullable(),
          bedId: ref.nullable(),
          testedOn: isoDate,
          lab: text(200),
          ph: z.number().min(0).max(14).nullable(),
          organicMatterPct: z.number().min(0).max(100).nullable(),
          nitrogen: text(40),
          phosphorus: text(40),
          potassium: text(40),
          recommendations: text(4000),
        }),
      )
      .max(5000),
    pests: z
      .array(
        z.object({
          id: ref,
          name: z.string().trim().min(1).max(80),
          crops: z.array(z.string().min(1).max(80)).min(1).max(40),
        }),
      )
      .max(1000),
    pestSightings: z
      .array(
        z.object({
          bedId: ref,
          plantingId: ref.nullable(),
          catalogPestId: z.string().min(1).max(80).nullable(),
          pestId: ref.nullable(),
          seenOn: isoDate,
          severity: z.enum(PEST_SEVERITIES as [PestSeverity, ...PestSeverity[]]),
          note: text(2000),
        }),
      )
      .max(50_000),
    companionPairs: z
      .array(
        z.object({
          plant: plantRef,
          otherPlant: plantRef,
          kind: z.string().min(1).max(40),
          reason: z.string().max(2000),
        }),
      )
      .max(5000),
    /**
     * Journal notes, oldest first, each photo as base64 (ADR 0063). Not in
     * files made before the journal; who wrote a note is not kept, as members
     * are not.
     */
    journal: z
      .array(
        z.object({
          bedId: ref.nullable(),
          plantingId: ref.nullable(),
          writtenOn: isoDate,
          note: z.string().trim().min(1).max(4000),
          photos: z.array(photos.journal).max(JOURNAL_PHOTOS_PER_ENTRY),
        }),
      )
      .max(20_000)
      .optional(),
    /** The property's own varieties (#308). Not in files made before them. */
    varieties: z
      .array(
        z.object({
          id: ref,
          plant: plantRef,
          name: z.string().trim().min(1).max(80),
          note: text(500),
          daysToMaturity: z.number().int().min(1).max(730).nullable(),
        }),
      )
      .max(5000)
      .optional(),
    /** Seed packets (#307). Not in files made before them. */
    seedPackets: z
      .array(
        z.object({
          plant: plantRef,
          varietyId: ref.nullable().optional(),
          packedForYear: year.nullable(),
          grams: z.number().min(0).max(100_000).nullable(),
          seeds: z.number().int().min(0).max(10_000_000).nullable(),
          note: text(500),
        }),
      )
      .max(5000)
      .optional(),
  });
}

/**
 * A property's backup, version 2: the `backup.json` of a tar archive whose
 * other entries are its photos, each named here by its file.
 *
 * @see ADR 0056
 */
export const propertyBackupSchema = backupSchema(2, {
  planting: photoFile('plantings'),
  journal: photoFile('journal'),
}).meta({ id: 'PropertyBackup', description: "A property's backup archive's backup.json." });

/** A property's backup, version 2; see {@link propertyBackupSchema}. */
export type PropertyBackupDto = z.infer<typeof propertyBackupSchema>;

/**
 * A property's backup file, version 1: one JSON file with every photo inside
 * it. Hedgerow no longer makes these, and still restores them.
 *
 * @see ADR 0056
 */
export const propertyBackupV1Schema = backupSchema(1, {
  planting: z
    .string()
    .max(400_000)
    .refine((v) => v.startsWith('data:image/'), 'Photo must be an image'),
  journal: z
    .string()
    .max(Math.ceil(JOURNAL_PHOTO_MAX_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Photo must be base64'),
});

/** A property's backup file, version 1; see {@link propertyBackupV1Schema}. */
export type PropertyBackupV1Dto = z.infer<typeof propertyBackupV1Schema>;

/**
 * What a restore made: the new property, and the plants this install's
 * catalog does not have, whose plantings and pairs were left out.
 */
export const restoreResultSchema = z
  .object({
    gardenId: z.guid(),
    name: z.string(),
    /** The names of the plants left out. */
    leftOut: z.array(z.string()),
  })
  .meta({ id: 'RestoreResult', description: 'The property a restore made.' });

/** What a restore made; see {@link restoreResultSchema}. */
export interface RestoreResultDto extends z.infer<typeof restoreResultSchema> {}

/**
 * A photo's file name in a backup archive.
 *
 * @param index - Its place among the archive's photos of that kind, from 0.
 * @param type - Its media type, `image/…`.
 */
export function backupPhotoFile(of: 'journal' | 'plantings', index: number, type: string): string {
  const subtype = type.slice('image/'.length);
  return `photos/${of}/${index}.${subtype === 'jpeg' ? 'jpg' : subtype}`;
}

/** The media type a backup archive's photo file name says, `image/…`. */
export function backupPhotoType(file: string): string {
  const ext = file.slice(file.lastIndexOf('.') + 1);
  return `image/${ext === 'jpg' ? 'jpeg' : ext}`;
}

/**
 * A data URL's image type and bytes, as a planting's photo is kept.
 *
 * @returns `null` for a data URL that is not an image, or whose data does not
 *   decode; a planting's photo is checked only for its `data:image/` start.
 */
export function dataUrlImage(url: string): { type: string; bytes: Uint8Array } | null {
  const match = /^data:(image\/[a-z0-9.+-]{1,20})(;base64)?,/.exec(url);
  const type = match?.[1];
  if (!match || !type) return null;
  const payload = url.slice(match[0].length);
  try {
    const bytes = match[2]
      ? Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(payload));
    return { type, bytes };
  } catch {
    // Not base64, or a broken %-escape: there is no image to keep.
    return null;
  }
}
