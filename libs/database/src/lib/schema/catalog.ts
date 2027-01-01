// The plant catalog: plants, favourites, catalog companions and pests, and the pipeline that imports them.
import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  real,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  boolean,
} from 'drizzle-orm/pg-core';
import type {
  NamedRootstockDto,
  PestControlsDto,
  PestRegionDto,
  RootstockCropCoefficientsDto,
  RootstockGrowthDto,
} from '@hedgerow/shared-types';
import { users } from './accounts';

export const plants = pgTable(
  'plants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    varietyKey: text('variety_key').notNull(),
    commonName: text('common_name').notNull(),
    species: text('species').notNull(),
    cultivar: text('cultivar'),
    plantType: text('plant_type').notNull(),
    zoneMin: integer('zone_min').notNull(),
    zoneMax: integer('zone_max').notNull(),
    sunRequirements: text('sun_requirements'),
    waterNeeds: text('water_needs'),
    daysToMaturity: integer('days_to_maturity'),
    spacingInches: integer('spacing_inches'),
    waterIntervalDays: integer('water_interval_days'),
    fertilizeIntervalDays: integer('fertilize_interval_days'),
    dwarfSpacingInches: integer('dwarf_spacing_inches'),
    semiDwarfSpacingInches: integer('semi_dwarf_spacing_inches'),
    standardSpacingInches: integer('standard_spacing_inches'),
    /** Trees only: rootstocks sold under a name, by size class; null if none. */
    namedRootstocks: jsonb('named_rootstocks').$type<NamedRootstockDto[]>(),
    /** Trees only: crop coefficients by rootstock class, where the dataset has them (#390). */
    rootstockCropCoefficients: jsonb(
      'rootstock_crop_coefficients',
    ).$type<RootstockCropCoefficientsDto>(),
    /** Trees only: height and years to fruit by rootstock class (#397). */
    rootstockGrowth: jsonb('rootstock_growth').$type<RootstockGrowthDto>(),
    /** Air temperature range for growth and soil temperature to sow, °C (ADR 0025). */
    growMinC: real('grow_min_c'),
    growMaxC: real('grow_max_c'),
    sowSoilMinC: real('sow_soil_min_c'),
    /** The soil pH the crop grows best in. */
    soilPhMin: real('soil_ph_min'),
    soilPhMax: real('soil_ph_max'),
    /** Seeds in a gram, a range across varieties and seed lots (#307). */
    seedsPerGramMin: real('seeds_per_gram_min'),
    seedsPerGramMax: real('seeds_per_gram_max'),
    /** The US Federal Seed Act minimum germination, in percent. */
    minGerminationPercent: integer('min_germination_percent'),
    /** Years seed stays viable stored cool and dry. */
    seedViabilityYears: integer('seed_viability_years'),
    /** Crop coefficients (Kc) and days per growth stage, after FAO-56. */
    kcInitial: real('kc_initial'),
    kcMid: real('kc_mid'),
    kcEnd: real('kc_end'),
    stageDaysInitial: integer('stage_days_initial'),
    stageDaysDevelopment: integer('stage_days_development'),
    stageDaysMid: integer('stage_days_mid'),
    stageDaysLate: integer('stage_days_late'),
    family: text('family'),
    /** The dataset crop this plant or variety belongs to; companion pairs name crops. */
    cropId: text('crop_id'),
    /** How much frost the crop survives: tender, half-hardy, or hardy. */
    frostTolerance: text('frost_tolerance'),
    /** Lives for years, so a planting of it outlives a season by default. */
    perennial: boolean('perennial').notNull().default(false),
    indoorFrostAnchor: text('indoor_frost_anchor'),
    indoorWeeksEarliest: integer('indoor_weeks_earliest'),
    indoorWeeksLatest: integer('indoor_weeks_latest'),
    sowFrostAnchor: text('sow_frost_anchor'),
    sowWeeksEarliest: integer('sow_weeks_earliest'),
    sowWeeksLatest: integer('sow_weeks_latest'),
    transplantFrostAnchor: text('transplant_frost_anchor'),
    transplantWeeksEarliest: integer('transplant_weeks_earliest'),
    transplantWeeksLatest: integer('transplant_weeks_latest'),
    /** A fall sowing, in weeks from the first frost (always that anchor). */
    fallSowWeeksEarliest: integer('fall_sow_weeks_earliest'),
    fallSowWeeksLatest: integer('fall_sow_weeks_latest'),
    /** The coldest USDA zone where the fall sowing lives through winter; null where any zone will do. */
    fallSowMinZone: integer('fall_sow_min_zone'),
    provider: text('provider'),
    providerExternalId: text('provider_external_id'),
    status: text('status').notNull().default('active'),
    /** Why the dataset retired it, in its words; null if it is not retired there. */
    retiredReason: text('retired_reason'),
    /** The variety key of the plant the dataset offers instead; null if none. */
    replacedByKey: text('replaced_by_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('plants_variety_key_uidx').on(t.varietyKey),
    index('plants_plant_type_idx').on(t.plantType),
    index('plants_zone_idx').on(t.zoneMin, t.zoneMax),
  ],
);

export const favorites = pgTable(
  'favorites',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    plantId: uuid('plant_id')
      .notNull()
      .references(() => plants.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    clientMutationId: text('client_mutation_id'),
  },
  (t) => [uniqueIndex('favorites_user_plant_uidx').on(t.userId, t.plantId)],
);

export const catalogSyncRuns = pgTable('catalog_sync_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  triggeredBy: text('triggered_by').notNull(),
  provider: text('provider').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  status: text('status').notNull().default('running'),
  plantsUpserted: integer('plants_upserted').notNull().default(0),
  errorMessage: text('error_message'),
});

export const catalogPipelineRuns = pgTable(
  'catalog_pipeline_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    triggeredBy: text('triggered_by').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    status: text('status').notNull().default('running'),
    plantsUpserted: integer('plants_upserted').notNull().default(0),
    plantsDeprecated: integer('plants_deprecated').notNull().default(0),
    plantsReactivated: integer('plants_reactivated').notNull().default(0),
    recordsRejected: integer('records_rejected').notNull().default(0),
    errorMessage: text('error_message'),
    /** SHA-256 of what a successful run published; an identical next run writes nothing. */
    catalogHash: text('catalog_hash'),
  },
  (t) => [
    uniqueIndex('catalog_pipeline_runs_one_running_uidx')
      .on(t.status)
      .where(sql`${t.status} = 'running'`),
    index('catalog_pipeline_runs_started_at_idx').on(t.startedAt),
  ],
);

export const catalogPipelineRunSources = pgTable(
  'catalog_pipeline_run_sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => catalogPipelineRuns.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    status: text('status').notNull(),
    recordsAccepted: integer('records_accepted').notNull().default(0),
    recordsRejected: integer('records_rejected').notNull().default(0),
    errorMessage: text('error_message'),
  },
  (t) => [uniqueIndex('catalog_pipeline_run_sources_run_source_uidx').on(t.runId, t.sourceId)],
);

export const catalogPipelineMergeDecisions = pgTable(
  'catalog_pipeline_merge_decisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => catalogPipelineRuns.id, { onDelete: 'cascade' }),
    varietyKey: text('variety_key').notNull(),
    contributingSources: text('contributing_sources').array().notNull(),
    fieldWinners: jsonb('field_winners').$type<Record<string, string>>().notNull(),
  },
  (t) => [uniqueIndex('catalog_pipeline_merge_decisions_run_key_uidx').on(t.runId, t.varietyKey)],
);

export const catalogPlantSources = pgTable(
  'catalog_plant_sources',
  {
    plantId: uuid('plant_id')
      .notNull()
      .references(() => plants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    externalId: text('external_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('catalog_plant_sources_plant_source_uidx').on(t.plantId, t.sourceId),
    index('catalog_plant_sources_source_id_idx').on(t.sourceId),
  ],
);

/**
 * Companion pairs from the dataset, between crops (not varieties). Replaced
 * whenever a catalog import writes plants. Household pairs stay in
 * companion_pairs and win for the same two plants.
 *
 * @see ADR 0030
 */
export const catalogCompanions = pgTable(
  'catalog_companions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    cropId: text('crop_id').notNull(),
    otherCropId: text('other_crop_id').notNull(),
    kind: text('kind').notNull(),
    benefits: text('benefits').array().notNull(),
    evidence: text('evidence').notNull(),
    reason: text('reason').notNull(),
    reference: text('reference'),
    shownIn: jsonb('shown_in')
      .$type<Array<{ where: string; zones: { min: number; max: number } | null }>>()
      .notNull(),
  },
  (t) => [
    index('catalog_companions_crop_id_idx').on(t.cropId),
    index('catalog_companions_other_crop_id_idx').on(t.otherCropId),
  ],
);

/**
 * Pests and diseases from the dataset, replaced whenever a catalog import
 * writes plants. Regional guidance is kept whole: the plant page
 * picks a region per member.
 *
 * @see ADR 0045
 */
export const catalogPests = pgTable(
  'catalog_pests',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    aliases: text('aliases').array().notNull(),
    scientificName: text('scientific_name'),
    kind: text('kind').notNull(),
    crops: text('crops').array().notNull(),
    signs: text('signs').notNull(),
    scoutStages: text('scout_stages').array().notNull(),
    controls: jsonb('controls').$type<PestControlsDto>().notNull(),
    occursIn: text('occurs_in').array(),
    regions: jsonb('regions').$type<PestRegionDto[]>().notNull(),
  },
  (t) => [index('catalog_pests_crops_idx').using('gin', t.crops)],
);
