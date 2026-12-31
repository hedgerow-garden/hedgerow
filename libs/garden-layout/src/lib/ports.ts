// What the layout reads and writes, in its own words (ADR 0057). The API
// passes repositories that fit; this library never names one.
import type {
  BedPestDto,
  CompanionPairDto,
  NamedRootstockDto,
  PriorCropDto,
  RootstockGrowthDto,
  SoilTestDto,
} from '@hedgerow/shared-types';

/** A planting on the plan, with the catalog fields the plan shows and checks. */
export interface LayoutPlantingRow {
  id: string;
  plantId: string;
  bedId: string | null;
  layoutXInches: number | null;
  layoutYInches: number | null;
  startMethod: string;
  indoorStartedOn: string | null;
  plannedOn: string | null;
  plantedOn: string | null;
  trayId: string | null;
  /** annual, perennial, or tree. */
  life: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  status: string;
  spacingInches: number | null;
  /** A tree's own spacing, from its rootstock; `null` for other plantings. */
  spacingFeet: number | null;
  sunRequirements: string | null;
  family: string | null;
  cropId: string | null;
  soilPhMin: number | null;
  soilPhMax: number | null;
  seedsPerGramMin: number | null;
  seedsPerGramMax: number | null;
  minGerminationPercent: number | null;
  seedViabilityYears: number | null;
  rootstock: string | null;
  dwarfSpacingInches: number | null;
  semiDwarfSpacingInches: number | null;
  standardSpacingInches: number | null;
  namedRootstocks: NamedRootstockDto[] | null;
  zoneMin: number;
  rootstockGrowth: RootstockGrowthDto | null;
}

/** Reads a season's plantings for the plan. */
export interface LayoutPlantingReader {
  /** @param seasonYear - Leave out for the current season. */
  listAllForLayout(gardenId: string, seasonYear?: number): Promise<LayoutPlantingRow[]>;
}

/** A bed as the plan draws it; its geometry is `null` until it is placed. */
export interface LayoutBedRow {
  id: string;
  name: string;
  originXInches: number | null;
  originYInches: number | null;
  lengthInches: number | null;
  widthInches: number | null;
  /** Degrees: 0 or 90. */
  orientation: number;
  sun: string | null;
  areaId: string;
  site: string;
  station: string | null;
  mulch: string;
}

/** Reads a property's beds. */
export interface LayoutBedReader {
  listByGarden(gardenId: string): Promise<LayoutBedRow[]>;
}

/** A walkway on the plan: a path, patio, or shed, which holds no plants. */
export interface LayoutWalkwayRow {
  id: string;
  name: string;
  nameNormalized: string;
  originXInches: number;
  originYInches: number;
  lengthInches: number;
  widthInches: number;
}

/** Reads and deletes a property's walkways. */
export interface LayoutWalkwayStore {
  listByGarden(gardenId: string): Promise<LayoutWalkwayRow[]>;
  /** @returns `false` when the property has no such walkway. */
  delete(gardenId: string, id: string): Promise<boolean>;
}

/** The property's seasons and what earlier ones leave for the plan. */
export interface LayoutYears {
  currentYear(gardenId: string): Promise<number>;
  /** Last years' crops and pests per bed, and the companion pairs that apply. */
  layoutAdvice(
    gardenId: string,
    seasonYear?: number,
  ): Promise<{ prior: PriorCropDto[]; pests: BedPestDto[]; pairs: CompanionPairDto[] }>;
}

/** Each area's and bed's latest soil test, by id. */
export interface LayoutSoilTests {
  latestByGarden(
    gardenId: string,
  ): Promise<{ areas: Map<string, SoilTestDto>; beds: Map<string, SoilTestDto> }>;
}

/** The property's typed areas: only each one's id and kind are read. */
export interface LayoutAreaKinds {
  listByGarden(gardenId: string): Promise<{ id: string; kind: string }[]>;
}

/** The property, for its hardiness zone. */
export interface LayoutGardenReader {
  /** @returns `null` when there is no such property. */
  getById(id: string): Promise<{ hardinessZone: number | null } | null>;
}

/** What a layout save writes, inside one transaction. */
export interface LayoutWrites {
  beds: {
    setGeometry(
      gardenId: string,
      id: string,
      geometry: {
        originXInches: number;
        originYInches: number;
        lengthInches: number;
        widthInches: number;
        orientation: number;
      },
    ): Promise<unknown>;
  };
  plantings: {
    setPlacement(
      gardenId: string,
      id: string,
      placement: { bedId: string; xInches: number; yInches: number },
    ): Promise<unknown>;
    /** Takes a transplant off its bed: it goes back to waiting. */
    clearPlacement(gardenId: string, id: string): Promise<unknown>;
    /** Keeps a direct-seeded planting in its bed but off the drawing. */
    clearLayoutCoords(gardenId: string, id: string): Promise<unknown>;
  };
  walkways: {
    upsert(
      gardenId: string,
      walkway: {
        id: string;
        name: string;
        nameNormalized: string;
        originXInches: number;
        originYInches: number;
        lengthInches: number;
        widthInches: number;
      },
    ): Promise<unknown>;
  };
}
