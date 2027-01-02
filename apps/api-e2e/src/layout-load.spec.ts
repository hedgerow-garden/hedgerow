import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { PlantRepository } from '@hedgerow/plant-catalog-data';
import { GardenMembershipRepository, GardenRepository } from '@hedgerow/gardens-data';
import {
  WalkwayRepository,
  BedRepository,
  PlantingAreaRepository,
  PlantingRepository,
  SoilTestRepository,
  YearRecordRepository,
} from '@hedgerow/plantings-data';
import { createDb, plants as plantsTable, transactionOn, users } from '@hedgerow/database';
import { WASHINGTON_PLACE } from '@hedgerow/garden-place';
import { GardenService } from '@hedgerow/gardens';
import { LayoutService } from '@hedgerow/garden-layout/server';
import { fastestOfThree } from './live-http';

const databaseUrl = process.env['DATABASE_URL'];

describe.skipIf(!databaseUrl)('layout assembly budget', () => {
  const { db, pool } = createDb(databaseUrl!);
  const gardens = new GardenService(new GardenRepository(db), new GardenMembershipRepository(db));
  const layouts = new LayoutService({
    memberships: new GardenMembershipRepository(db),
    plantings: new PlantingRepository(db),
    beds: new BedRepository(db),
    walkways: new WalkwayRepository(db),
    years: new YearRecordRepository(db),
    soilTests: new SoilTestRepository(db),
    plantingAreas: new PlantingAreaRepository(db),
    transaction: transactionOn(db, (tx) => ({
      beds: new BedRepository(tx),
      plantings: new PlantingRepository(tx),
      walkways: new WalkwayRepository(tx),
    })),
    gardens: new GardenRepository(db),
  });
  const plants = new PlantRepository(db);
  const beds = new BedRepository(db);
  const plantings = new PlantingRepository(db);

  // What the test adds, removed afterwards: a catalog plant left behind
  // would sit in the catalog other tests browse.
  const created: { userId?: string; plantId?: string } = {};

  afterAll(async () => {
    // The user's property and its plantings go with the user.
    if (created.userId) await db.delete(users).where(eq(users.id, created.userId));
    if (created.plantId) await db.delete(plantsTable).where(eq(plantsTable.id, created.plantId));
    await pool.end();
  });

  // Setup is 200 writes. The 1000ms budget below is assembly only.
  it('assembles a 100-placement layout in under 1000ms', async () => {
    const [user] = await db
      .insert(users)
      .values({
        email: `load-layout-${Date.now()}@example.com`,
        passwordHash: 'x',
        displayName: 'Load',
      })
      .returning();
    if (!user) throw new Error('failed to insert user');
    created.userId = user.id;

    const garden = await gardens.create(user.id, { name: 'Load layout', place: WASHINGTON_PLACE });
    const plant = await plants.upsertByVarietyKey({
      varietyKey: `load-layout-${Date.now()}`,
      commonName: 'Load Tomato',
      species: 'Solanum lycopersicum',
      cultivar: 'Load',
      plantType: 'vegetable',
      zoneMin: 4,
      zoneMax: 10,
      sunRequirements: null,
      waterNeeds: null,
      daysToMaturity: 70,
      spacingInches: 12,
      provider: 'fixture',
      providerExternalId: 'load-tomato',
    });
    if (!plant) throw new Error('failed to upsert plant');
    created.plantId = plant.id;

    const area = await new PlantingAreaRepository(db).ensure(garden.id, 'vegetable');
    const bed = await beds.insert({
      gardenId: garden.id,
      areaId: area.id,
      name: 'Load bed',
      nameNormalized: 'load bed',
      originXInches: 0,
      originYInches: 0,
      lengthInches: 240,
      widthInches: 240,
      orientation: 0,
    });

    for (let i = 0; i < 100; i++) {
      const row = await plantings.insert({
        gardenId: garden.id,
        plantId: plant.id,
        bedId: bed.id,
        plantedOn: null,
        harvestedOn: null,
      });
      await plantings.setPlacement(garden.id, row.id, {
        bedId: bed.id,
        xInches: 12 + (i % 10) * 18,
        yInches: 12 + Math.floor(i / 10) * 18,
      });
    }

    const ms = await fastestOfThree(() => layouts.get(user.id, garden.id));
    const layout = await layouts.get(user.id, garden.id);
    expect(layout.plantings.filter((p) => p.placement).length).toBe(100);
    expect(ms, `garden.layout.assembly_ms=${ms}`).toBeLessThan(1000);
  }, 60_000);
});
