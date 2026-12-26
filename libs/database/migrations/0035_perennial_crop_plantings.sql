-- Plantings made before ADR 0042 defaulted to annual, so closing a season
-- removed an asparagus bed or a currant bush. Give them the life a new planting
-- of the same plant gets (lifeForPlant): perennial for a herbaceous perennial
-- and for canes, shrubs, and vines. Trees already had their own life (#341).
UPDATE "garden_plantings" AS gp
SET "life" = 'perennial', "updated_at" = now()
FROM "plants" AS p
WHERE p."id" = gp."plant_id"
  AND gp."life" = 'annual'
  AND (p."perennial" OR p."plant_type" IN ('cane', 'shrub', 'vine'));
