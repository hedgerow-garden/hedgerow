import { z } from 'zod';

/**
 * How a member sees lengths. Lengths are stored in inches either way.
 *
 * @see ADR 0024
 */
export const UNITS = ['imperial', 'metric'] as const;
/** How a member sees lengths. */
export type Units = (typeof UNITS)[number];

/** What a member may do with a property. */
export const gardenRoleSchema = z
  .enum(['owner', 'collaborator', 'viewer'])
  .meta({ id: 'GardenRole' });
export const inviteRoleSchema = z.enum(['collaborator', 'viewer']);

export const monthDaySchema = z
  .object({
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
  })
  .meta({ id: 'MonthDay', description: 'A day of the year.' });

const listQueryProblem = 'Invalid list query';

/** A page of the member's properties. */
export const gardenListQuerySchema = z.object({
  page: z.coerce.number(listQueryProblem).int(listQueryProblem).min(1, listQueryProblem).default(1),
  pageSize: z.coerce
    .number(listQueryProblem)
    .int(listQueryProblem)
    .min(1, listQueryProblem)
    .max(100, listQueryProblem)
    .default(20),
});
/** A page of the member's properties, once defaults are applied. */
export type GardenListQuery = z.infer<typeof gardenListQuerySchema>;

const confirmedAddress = 'A confirmed garden address is required';

/** A confirmed place for a property: a street address, or a point pinned on the map. */
export const placeCandidateSchema = z
  .object({
    /** The address as shown, or `Pin near …` for a pinned point. */
    formattedAddress: z.string().trim().min(1, confirmedAddress).max(300, confirmedAddress),
    /** Degrees, -90 to 90. */
    latitude: z.number().min(-90, confirmedAddress).max(90, confirmedAddress),
    /** Degrees, -180 to 180. */
    longitude: z.number().min(-180, confirmedAddress).max(180, confirmedAddress),
    /** The OpenStreetMap object (`node/123`), or `pin:` and the point for a pinned one. */
    placeId: z.string().trim().min(1, confirmedAddress).max(300, confirmedAddress),
    postalCode: z.string().nullable(),
    /** ISO 3166-1 alpha-2, upper case; null when unknown. */
    countryCode: z.string().nullable(),
  })
  .meta({ id: 'PlaceCandidate', description: 'A confirmed place for a property.' });
export interface PlaceCandidateDto extends z.infer<typeof placeCandidateSchema> {}

/** What an address search found. */
export const placeLookupSchema = z
  .object({
    /** At most five. */
    candidates: z.array(placeCandidateSchema),
    /** More matched than were returned; the household should type more of the address. */
    truncated: z.boolean(),
  })
  .meta({ id: 'PlaceLookup', description: 'What an address search found.' });
export interface PlaceLookupDto extends z.infer<typeof placeLookupSchema> {}

const addressRequired = 'A garden address is required';

/** An address search. */
export const placeLookupBodySchema = z
  .object({
    query: z
      .string({ error: addressRequired })
      .trim()
      .min(1, addressRequired)
      .max(300, 'Type a street address. A city, region, or country is not a garden site.'),
    /**
     * `street` (the default) answers only street addresses, which a property
     * can be saved at; `area` answers any place, such as a village, to centre
     * the pin map on.
     */
    scope: z.enum(['street', 'area']).default('street'),
  })
  .meta({ id: 'PlaceLookupBody', description: 'An address search.' });
export type PlaceScope = z.infer<typeof placeLookupBodySchema>['scope'];

const pinOnMap = 'Pin a point on the map';

/** A point a household pinned on the map, for a property without a findable address. */
export const placePinBodySchema = z
  .object({
    latitude: z.number({ error: pinOnMap }).min(-90, pinOnMap).max(90, pinOnMap),
    longitude: z.number({ error: pinOnMap }).min(-180, pinOnMap).max(180, pinOnMap),
  })
  .meta({ id: 'PlacePinBody', description: 'A point pinned on the map.' });

export const gardenCreateSchema = z
  .object({
    name: z.string().min(1).max(120),
    notes: z.string().max(4000).nullable().optional(),
    hardinessZone: z.number().int().min(1).max(13).nullable().optional(),
    lastFrost: monthDaySchema.nullable().optional(),
    firstFrost: monthDaySchema.nullable().optional(),
    lengthInches: z.number().int().min(6).max(2400).optional(),
    widthInches: z.number().int().min(6).max(2400).optional(),
    /** Leave out for a property with no location: its zone and frost dates are entered by hand. */
    place: placeCandidateSchema.optional(),
  })
  .meta({ id: 'GardenCreate', description: 'A new property.' });

export const gardenPatchSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    notes: z.string().max(4000).nullable().optional(),
    hardinessZone: z.number().int().min(1).max(13).nullable().optional(),
    lastFrost: monthDaySchema.nullable().optional(),
    firstFrost: monthDaySchema.nullable().optional(),
    lengthInches: z.number().int().min(6).max(2400).optional(),
    widthInches: z.number().int().min(6).max(2400).optional(),
    place: placeCandidateSchema.optional(),
  })
  .meta({ id: 'GardenPatch', description: 'A change to a property.' });

export const gardenInviteSchema = z
  .object({
    email: z.email(),
    role: inviteRoleSchema,
  })
  .meta({ id: 'GardenInvite', description: 'An invitation to a property.' });

export const gardenMemberPatchSchema = z
  .object({
    role: gardenRoleSchema,
  })
  .meta({ id: 'GardenMemberPatch', description: "A member's new role." });

export type GardenCreateParsed = z.infer<typeof gardenCreateSchema>;
export type GardenPatchParsed = z.infer<typeof gardenPatchSchema>;
export type GardenInviteParsed = z.infer<typeof gardenInviteSchema>;
export type GardenMemberPatchParsed = z.infer<typeof gardenMemberPatchSchema>;

const unitsProblem = 'Units must be imperial or metric';
export const unitsSchema = z
  .strictObject({ units: z.enum(UNITS, { error: unitsProblem }) }, { error: unitsProblem })
  .meta({ id: 'UnitsBody', description: 'How a member sees lengths.' });

const conventionalProblem = 'Say whether to show conventional options';
/** Whether pest advice lists conventional products beside organic ones (ADR 0044). */
export const conventionalOptionsSchema = z
  .strictObject({ show: z.boolean({ error: conventionalProblem }) }, { error: conventionalProblem })
  .meta({
    id: 'ConventionalOptionsBody',
    description: 'Whether pest advice lists conventional products beside organic ones.',
  });
