import { z } from 'zod';
import { areaKindSchema, bedSiteSchema, bedStationSchema, mulchSchema } from './placement';
import { isoDate } from './planting.schemas';

const inch = z.number().int();
const sizeProblem = 'Bed length and width must be at least 1 inch';

/** How much sun a bed gets. */
export const bedSunSchema = z.enum(['full', 'part', 'shade']).meta({ id: 'BedSun' });
/** How much sun a bed gets. */
export type BedSun = z.infer<typeof bedSunSchema>;

/** Schema for {@link NamedBedDto}. */
export const namedBedSchema = z
  .object({
    id: z.guid(),
    name: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    sun: bedSunSchema.nullable().optional(),
    site: bedSiteSchema.optional(),
    station: bedStationSchema.nullable().optional(),
    mulch: mulchSchema.optional(),
    /** The typed area the bed belongs to. */
    areaId: z.guid().nullable().optional(),
  })
  .meta({ id: 'NamedBed', description: 'A bed, by name, without its place on the plan.' });

/** A bed, by name, without its place on the plan. */
export interface NamedBedDto extends z.infer<typeof namedBedSchema> {}

/** A level as the soil lab reported it; labs differ in method and units, so only the level is kept. */
export const nutrientLevelSchema = z.enum(['low', 'medium', 'high']).meta({ id: 'NutrientLevel' });
/** A level as the soil lab reported it; see {@link nutrientLevelSchema}. */
export type NutrientLevel = z.infer<typeof nutrientLevelSchema>;

/**
 * Schema for {@link SoilTestDto}.
 *
 * @see ADR 0033
 */
export const soilTestSchema = z
  .object({
    id: z.guid(),
    areaId: z.guid().nullable(),
    bedId: z.guid().nullable(),
    testedOn: isoDate,
    lab: z.string().nullable(),
    ph: z.number().nullable(),
    organicMatterPct: z.number().nullable(),
    nitrogen: nutrientLevelSchema.nullable(),
    phosphorus: nutrientLevelSchema.nullable(),
    potassium: nutrientLevelSchema.nullable(),
    /** The lab's own recommendations, as written. */
    recommendations: z.string().nullable(),
  })
  .meta({ id: 'SoilTest', description: 'One soil test, of an area or of a bed.' });

/**
 * One soil test, of an area or of a bed whose soil differs; the
 * bed's own test wins. Every measurement is optional; a lab may report only some.
 *
 * @see ADR 0033
 */
export interface SoilTestDto extends z.infer<typeof soilTestSchema> {}

/** The answer to deleting a soil test: the owner's latest test once it is gone. */
export const soilTestRemovedSchema = z
  .object({ latest: soilTestSchema.nullable() })
  .meta({ id: 'SoilTestRemoved' });

const nutrientLevel = nutrientLevelSchema.nullable().default(null);

/** Schema for {@link SoilTestCreateDto}: at least one result. */
export const soilTestCreateSchema = z
  .object({
    testedOn: isoDate,
    lab: z.string().trim().max(120).nullable().default(null),
    ph: z.number().min(0).max(14).nullable().default(null),
    organicMatterPct: z.number().min(0).max(100).nullable().default(null),
    nitrogen: nutrientLevel,
    phosphorus: nutrientLevel,
    potassium: nutrientLevel,
    recommendations: z.string().trim().max(4000).nullable().default(null),
  })
  .refine(
    (test) =>
      test.ph !== null ||
      test.organicMatterPct !== null ||
      test.nitrogen !== null ||
      test.phosphorus !== null ||
      test.potassium !== null ||
      Boolean(test.recommendations),
    'Enter at least one result from the test',
  )
  .meta({ id: 'SoilTestCreate', description: 'Recording a soil test.' });

/**
 * Recording a soil test: the results the lab gave, at least one, every
 * result present or null. A client may leave results out; the schema fills
 * them with null.
 */
export interface SoilTestCreateDto extends z.infer<typeof soilTestCreateSchema> {}

/** What a soil test belongs to. */
export type SoilTestOwner = { areaId: string } | { bedId: string };

/** Schema for {@link PropertyAreaDto}. */
export const propertyAreaSchema = z
  .object({ id: z.guid(), name: z.string(), kind: areaKindSchema })
  .meta({ id: 'PropertyArea', description: 'A typed area of a property.' });

/** A typed area of a property: a vegetable garden, fruit garden, or greenhouse. */
export interface PropertyAreaDto extends z.infer<typeof propertyAreaSchema> {}

/** Schema for {@link TrayDto}. */
export const traySchema = z
  .object({ id: z.guid(), areaId: z.guid(), name: z.string() })
  .meta({ id: 'Tray', description: 'A named seed-starting tray in a greenhouse.' });

/** A named seed-starting tray in a greenhouse. */
export interface TrayDto extends z.infer<typeof traySchema> {}

/** Schema for {@link BedCreateDto}. */
export const bedCreateSchema = z
  .object({
    /** The client's id for the bed, so a retried create finds the bed it made. */
    id: z.uuid().optional(),
    name: z.string({ error: 'Bed name is required' }),
    lengthInches: inch.min(1, sizeProblem),
    widthInches: inch.min(1, sizeProblem),
    originXInches: inch.optional(),
    originYInches: inch.optional(),
    site: bedSiteSchema.optional(),
    station: bedStationSchema.optional(),
    mulch: mulchSchema.optional(),
    areaId: z.uuid().optional(),
  })
  .meta({ id: 'BedCreate', description: 'Adding a bed.' });

/** Adding a bed. */
export interface BedCreateDto extends z.input<typeof bedCreateSchema> {}

/** A new bed as the service takes it. */
export type BedCreateParsed = z.infer<typeof bedCreateSchema>;

/** Schema for {@link BedPatchDto}. */
export const bedPatchSchema = z
  .object({
    name: z.string({ error: 'Bed name is required' }),
    /** Move the bed to another area; its plants must suit it. */
    areaId: z.uuid().optional(),
    sun: bedSunSchema.nullable().optional(),
    site: bedSiteSchema.optional(),
    mulch: mulchSchema.optional(),
  })
  .meta({ id: 'BedPatch', description: 'Renaming or moving a bed, or changing its ground.' });

/** Renaming or moving a bed, or changing its ground. */
export interface BedPatchDto extends z.input<typeof bedPatchSchema> {}

/** A bed change as the service takes it. */
export type BedPatchParsed = z.infer<typeof bedPatchSchema>;

const areaKindProblem = 'Choose a vegetable garden, fruit garden, or greenhouse';

/** Adding a typed area to a property. */
export const areaCreateSchema = z
  .object(
    { kind: z.enum(areaKindSchema.options, { error: areaKindProblem }) },
    {
      error: areaKindProblem,
    },
  )
  .meta({ id: 'AreaCreate', description: 'Adding a typed area.' });

/** Renaming a typed area. */
export const areaPatchSchema = z
  .object({
    name: z
      .string({ error: 'Area name is required' })
      .trim()
      .min(1, 'Area name is required')
      .max(120, 'Area name must be at most 120 characters'),
  })
  .meta({ id: 'AreaPatch', description: 'Renaming a typed area.' });

/** Adding a seed-starting tray to the property's greenhouse. */
export const trayCreateSchema = z
  .object(
    {
      name: z
        .string({ error: 'Tray name is required' })
        .trim()
        .min(1, 'Tray name is required')
        .max(120, 'Tray name must be at most 120 characters'),
    },
    { error: 'Tray name is required' },
  )
  .meta({ id: 'TrayCreate', description: 'Adding a tray.' });
