import { z } from 'zod';
import { growingGuidanceSchema } from './calendar';
import { plantPestSchema } from './pests';
import {
  catalogCompanionSchema,
  cropCoefficientsSchema,
  plantReplacementSchema,
  plantStatusSchema,
  plantSummarySchema,
  plantVarietySchema,
  rootstockCropCoefficientsSchema,
  rootstockGrowthSchema,
  seedingSchema,
  soilPhSchema,
  sowingTemperatureSchema,
} from './plant';

// A file of its own: `calendar.ts` imports `plant.ts`, so the growing
// guidance a plant page carries cannot be imported there.

/** Schema for {@link PlantDetailDto}. */
export const plantDetailSchema = plantSummarySchema
  .extend({
    sunRequirements: z.string().nullable(),
    waterNeeds: z.string().nullable(),
    daysToMaturity: z.number().nullable(),
    spacingInches: z.number().nullable(),
    waterIntervalDays: z.number().nullable(),
    fertilizeIntervalDays: z.number().nullable(),
    status: plantStatusSchema,
    /** Why the dataset retired it, in its words; null if it is not retired there. */
    retiredReason: z.string().nullable(),
    /** What the dataset offers instead of a retired plant; null if nothing, or if that is retired too. */
    replacement: plantReplacementSchema.nullable(),
    isFavorite: z.boolean(),
    growingGuidance: growingGuidanceSchema,
    sowingTemperature: sowingTemperatureSchema.nullable(),
    soilPh: soilPhSchema.nullable(),
    /** Seed facts; null when the dataset has none for the crop. */
    seeding: seedingSchema.nullable(),
    cropCoefficients: cropCoefficientsSchema.nullable(),
    /** Trees only: crop coefficients by rootstock class, where the dataset has them. */
    rootstockCropCoefficients: rootstockCropCoefficientsSchema.nullable(),
    /** Trees only: height and years to fruit by rootstock class, where the dataset has them. */
    rootstockGrowth: rootstockGrowthSchema.nullable(),
    /**
     * Companion pairs for this plant's crop, those shown nearest the member's
     * properties first (by USDA hardiness zone).
     */
    companions: z.array(catalogCompanionSchema),
    /** The zones of the member's properties the order was ranked for. */
    companionZones: z.array(z.number()),
    /** Pests and diseases of this crop, by name, with guidance for the member's properties. */
    pests: z.array(plantPestSchema),
    /** The other catalog entries of the same crop (the crop itself and its varieties), A to Z. */
    varieties: z.array(plantVarietySchema),
  })
  .meta({ id: 'PlantDetail', description: "A catalog plant's page." });

/** A catalog plant's page: growing facts, companions, pests, and varieties. */
export interface PlantDetailDto extends z.infer<typeof plantDetailSchema> {}
