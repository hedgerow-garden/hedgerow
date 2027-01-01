import type { GardenRole, LayoutPutDto, SoilTestDto } from '@hedgerow/shared-types';
import { LayoutService } from './layout-service';
import type { LayoutPlantingRow } from './ports';

/** What a planting reads as when neither it nor its plant says otherwise. */
const PLANTING_DEFAULTS = {
  plannedOn: null,
  plantedOn: null,
  trayId: null,
  life: 'annual',
  rootstock: null,
  spacingFeet: null,
  sunRequirements: null,
  family: null,
  cropId: null,
  soilPhMin: null,
  soilPhMax: null,
  seedsPerGramMin: null,
  seedsPerGramMax: null,
  minGerminationPercent: null,
  seedViabilityYears: null,
  dwarfSpacingInches: null,
  semiDwarfSpacingInches: null,
  standardSpacingInches: null,
  namedRootstocks: null,
  zoneMin: 1,
  rootstockGrowth: null,
};

const tomato = {
  id: 'plant-tomato',
  commonName: 'Cherry Tomato',
  species: 'Solanum lycopersicum',
  cultivar: 'Cherry',
  plantType: 'vegetable' as const,
  status: 'active' as const,
  spacingInches: 24,
  soilPhMin: 6.2,
  soilPhMax: 6.8,
  seedsPerGramMin: 350,
  seedsPerGramMax: 400,
  minGerminationPercent: 75,
  seedViabilityYears: 3,
};

const basil = {
  id: 'plant-basil',
  commonName: 'Sweet Basil',
  species: 'Ocimum basilicum',
  cultivar: null,
  plantType: 'herb' as const,
  status: 'active' as const,
  spacingInches: 12,
};

const unknown = {
  id: 'plant-unknown',
  commonName: 'Mystery',
  species: 'Unknown sp.',
  cultivar: null,
  plantType: 'herb' as const,
  status: 'active' as const,
  spacingInches: null as number | null,
};

const maple = {
  id: 'plant-maple',
  commonName: 'Red Maple',
  species: 'Acer rubrum',
  cultivar: null,
  plantType: 'tree' as const,
  status: 'deprecated' as const,
  spacingInches: 36,
  dwarfSpacingInches: 24,
  zoneMin: 3,
  rootstockGrowth: { dwarf: { heightM: { min: 2, max: 3 }, yearsToFruit: null } },
  namedRootstocks: [
    {
      id: 'small',
      name: 'Small',
      sizeClass: 'dwarf' as const,
      sizePercent: null,
      spacingInches: null,
      support: 'young' as const,
      notes: null,
      minZone: 5,
    },
  ],
};

export function createLayoutMemory() {
  const ownerId = 'owner-1';
  const viewerId = 'viewer-1';
  const strangerId = 'stranger-1';
  const gardenId = 'garden-1';
  const plants = new Map<
    string,
    {
      id: string;
      commonName: string;
      species: string;
      cultivar: string | null;
      plantType: 'vegetable' | 'herb' | 'tree';
      status: 'active' | 'deprecated';
      spacingInches: number | null;
      soilPhMin?: number;
      soilPhMax?: number;
      seedsPerGramMin?: number;
      seedsPerGramMax?: number;
      minGerminationPercent?: number;
      seedViabilityYears?: number;
      dwarfSpacingInches?: number;
      zoneMin?: number;
      rootstockGrowth?: typeof maple.rootstockGrowth;
      namedRootstocks?: typeof maple.namedRootstocks;
    }
  >([
    [tomato.id, tomato],
    [basil.id, basil],
    [unknown.id, unknown],
    [maple.id, maple],
  ]);
  const memberships = new Map<string, { gardenId: string; userId: string; role: GardenRole }>([
    [`${gardenId}:${ownerId}`, { gardenId, userId: ownerId, role: 'owner' }],
    [`${gardenId}:${viewerId}`, { gardenId, userId: viewerId, role: 'viewer' }],
  ]);

  type BedRow = {
    id: string;
    gardenId: string;
    name: string;
    originXInches: number | null;
    originYInches: number | null;
    lengthInches: number | null;
    widthInches: number | null;
    orientation: number;
    sun: string | null;
    areaId: string;
    site: string;
    station: string | null;
    mulch: string;
    createdAt: Date;
    updatedAt: Date;
  };
  type PlantingRow = {
    id: string;
    /** Set on a planting of the next season only; others are this season's. */
    nextSeason?: boolean;
    /** On both seasons' plans, as a perennial or tree is. */
    bothSeasons?: boolean;
    gardenId: string;
    plantId: string;
    bedId: string | null;
    layoutXInches: number | null;
    layoutYInches: number | null;
    startMethod: string;
    indoorStartedOn: string | null;
    life?: string;
    rootstock?: string | null;
    spacingFeet?: number | null;
    createdAt: Date;
    updatedAt: Date;
  };

  type WalkwayRow = {
    id: string;
    gardenId: string;
    name: string;
    nameNormalized: string;
    originXInches: number;
    originYInches: number;
    lengthInches: number;
    widthInches: number;
  };

  const bedRows = new Map<string, BedRow>();
  const plantingRows = new Map<string, PlantingRow>();
  const walkwayRows = new Map<string, WalkwayRow>();
  let seq = 0;

  function withPlant(row: PlantingRow): LayoutPlantingRow {
    const plant = plants.get(row.plantId)!;
    return { ...PLANTING_DEFAULTS, ...plant, ...row };
  }

  const membershipRepo = {
    async get(gId: string, userId: string) {
      return memberships.get(`${gId}:${userId}`) ?? null;
    },
  };

  const bedRepo = {
    async listByGarden(gId: string) {
      return [...bedRows.values()]
        .filter((b) => b.gardenId === gId)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async setGeometry(gId: string, id: string, geo: LayoutPutDto['beds'][0]) {
      const row = bedRows.get(id);
      if (!row || row.gardenId !== gId) return null;
      row.originXInches = geo.originXInches;
      row.originYInches = geo.originYInches;
      row.lengthInches = geo.lengthInches;
      row.widthInches = geo.widthInches;
      row.orientation = geo.orientation;
      row.updatedAt = new Date();
      return row;
    },
    async clearGeometry(gId: string, id: string) {
      const row = bedRows.get(id);
      if (!row || row.gardenId !== gId) return null;
      row.originXInches = null;
      row.originYInches = null;
      row.lengthInches = null;
      row.widthInches = null;
      row.orientation = 0;
      row.updatedAt = new Date();
      return row;
    },
  };

  const plantingRepo = {
    async listAllForLayout(gId: string, seasonYear?: number) {
      // Newest first, ties by id, as PlantingRepository orders them: plantings
      // added in the same millisecond must not come back in a different order.
      return [...plantingRows.values()]
        .filter(
          (r) =>
            r.gardenId === gId &&
            (Boolean(r.bothSeasons) || Boolean(r.nextSeason) === (seasonYear !== undefined)),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
        .map(withPlant);
    },
    async setPlacement(
      gId: string,
      id: string,
      placement: { bedId: string; xInches: number; yInches: number },
    ) {
      const row = plantingRows.get(id);
      if (!row || row.gardenId !== gId) return null;
      row.bedId = placement.bedId;
      row.layoutXInches = placement.xInches;
      row.layoutYInches = placement.yInches;
      row.updatedAt = new Date();
      return row;
    },
    async clearLayoutCoords(gId: string, id: string) {
      const row = plantingRows.get(id);
      if (!row || row.gardenId !== gId) return null;
      row.layoutXInches = null;
      row.layoutYInches = null;
      row.updatedAt = new Date();
      return row;
    },
    async clearPlacement(gId: string, id: string) {
      const row = plantingRows.get(id);
      if (!row || row.gardenId !== gId) return null;
      row.bedId = null;
      row.layoutXInches = null;
      row.layoutYInches = null;
      row.updatedAt = new Date();
      return row;
    },
  };

  const walkwayRepo = {
    async listByGarden(gId: string) {
      return [...walkwayRows.values()]
        .filter((a) => a.gardenId === gId)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async getInGarden(gId: string, id: string) {
      const row = walkwayRows.get(id);
      return row && row.gardenId === gId ? row : null;
    },
    async findByNormalizedName(gId: string, nameNormalized: string) {
      return (
        [...walkwayRows.values()].find(
          (a) => a.gardenId === gId && a.nameNormalized === nameNormalized,
        ) ?? null
      );
    },
    async upsert(
      gId: string,
      input: {
        id: string;
        name: string;
        nameNormalized: string;
        originXInches: number;
        originYInches: number;
        lengthInches: number;
        widthInches: number;
      },
    ) {
      const row: WalkwayRow = { gardenId: gId, ...input };
      walkwayRows.set(row.id, row);
      return row;
    },
    async delete(gId: string, id: string) {
      const row = walkwayRows.get(id);
      if (!row || row.gardenId !== gId) return false;
      walkwayRows.delete(id);
      return true;
    },
  };

  const soilTests = { areas: new Map<string, SoilTestDto>(), beds: new Map<string, SoilTestDto>() };
  /** The property; a test sets its hardiness zone. */
  const garden = { hardinessZone: null as number | null };
  /** The property's typed areas; a bed in none of them counts as in a vegetable garden. */
  const plantingAreas: { id: string; kind: string }[] = [];
  const service = new LayoutService({
    memberships: membershipRepo,
    plantings: plantingRepo,
    beds: bedRepo,
    walkways: walkwayRepo,
    years: {
      currentYear: async () => new Date().getUTCFullYear(),
      layoutAdvice: async () => ({ prior: [], pests: [], pairs: [] }),
    },
    soilTests: { latestByGarden: async () => soilTests },
    plantingAreas: { listByGarden: async () => plantingAreas },
    // In memory there is nothing to roll back; the db specs test that.
    transaction: (work) => work({ beds: bedRepo, plantings: plantingRepo, walkways: walkwayRepo }),
    gardens: { getById: async () => garden },
  });

  function addBed(name: string, id?: string) {
    const now = new Date();
    const row: BedRow = {
      id: id ?? `bed-${++seq}`,
      gardenId,
      name,
      originXInches: null,
      originYInches: null,
      lengthInches: null,
      widthInches: null,
      orientation: 0,
      sun: null,
      areaId: 'area-vegetable',
      site: 'in_ground',
      station: null,
      mulch: 'none',
      createdAt: now,
      updatedAt: now,
    };
    bedRows.set(row.id, row);
    return row;
  }

  function addPlanting(
    plantId: string,
    bedId: string | null = null,
    tree?: { life: string; rootstock: string | null; spacingFeet?: number },
  ) {
    const now = new Date();
    const row: PlantingRow = {
      id: `planting-${++seq}`,
      gardenId,
      plantId,
      bedId,
      layoutXInches: null,
      layoutYInches: null,
      startMethod: 'direct_seed',
      indoorStartedOn: null,
      ...tree,
      createdAt: now,
      updatedAt: now,
    };
    plantingRows.set(row.id, row);
    return row;
  }

  return {
    service,
    ownerId,
    viewerId,
    strangerId,
    gardenId,
    addBed,
    addPlanting,
    soilTests,
    garden,
    plantingAreas,
    plantings: plantingRepo,
    tomato,
    basil,
    unknown,
    maple,
  };
}
