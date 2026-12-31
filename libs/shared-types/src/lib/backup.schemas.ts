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

/**
 * A property's backup file, version 1: everything a member sees of it, with
 * links between its parts by the ids it had. Members are not in it. Sizes
 * are bounded so a file cannot be made to exhaust the server.
 *
 * @see ADR 0056
 */
export const propertyBackupSchema = z
  .object({
    format: z.literal('hedgerow-property-backup'),
    version: z.literal(1),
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
          photo: z
            .string()
            .max(400_000)
            .refine((v) => v.startsWith('data:image/'), 'Photo must be an image')
            .nullable(),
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
          photos: z
            .array(
              z
                .string()
                .max(Math.ceil(JOURNAL_PHOTO_MAX_BYTES / 3) * 4)
                .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Photo must be base64'),
            )
            .max(JOURNAL_PHOTOS_PER_ENTRY),
        }),
      )
      .max(20_000)
      .optional(),
    /** Seed packets (#307). Not in files made before them. */
    seedPackets: z
      .array(
        z.object({
          plant: plantRef,
          packedForYear: year.nullable(),
          grams: z.number().min(0).max(100_000).nullable(),
          seeds: z.number().int().min(0).max(10_000_000).nullable(),
          note: text(500),
        }),
      )
      .max(5000)
      .optional(),
  })
  .meta({ id: 'PropertyBackup', description: "A property's backup file, version 1." });

/** A property's backup file. */
export type PropertyBackupDto = z.infer<typeof propertyBackupSchema>;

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
