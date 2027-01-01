// What plantings, beds, soil tests, and seasons read and write, in this
// library's own words (ADR 0057). The API passes repositories that fit; this
// library never names one.
import type {
  AreaKind,
  NamedRootstockDto,
  RootstockGrowthDto,
  SeasonDto,
  SoilTestCreateDto,
  SoilTestDto,
  SoilTestOwner,
} from '@hedgerow/shared-types';

// ---- The property and its plants ----------------------------------------

/** The property: its name for export files, its zone for the plantings list. */
export interface PlantingGardenReader {
  /** @returns `null` when there is no such property. */
  getById(id: string): Promise<{ name: string; hardinessZone: number | null } | null>;
}

/** A catalog plant: what decides where it may grow and how long it lives. */
export interface PlantingPlant {
  id: string;
  plantType: string;
  perennial: boolean;
}

/** Finds a catalog plant. */
export interface PlantingPlantReader {
  /** @returns `null` when there is no such plant. */
  getById(id: string): Promise<PlantingPlant | null>;
}

// ---- Plantings -----------------------------------------------------------

/** A planting with its plant, and the plant the catalog offers once it is retired. */
export interface PlantingRow {
  id: string;
  plantId: string;
  /** The property's own variety of the plant (#308); `null` for the plant as the catalog has it. */
  varietyId: string | null;
  commonName: string;
  species: string;
  /** The variety's name when it has one, else the catalog plant's cultivar. */
  cultivar: string | null;
  plantType: string;
  status: string;
  replacementId: string | null;
  replacementCommonName: string | null;
  replacementCultivar: string | null;
  replacementPlantType: string | null;
  plannedOn: string | null;
  plantedOn: string | null;
  harvestedOn: string | null;
  bedId: string | null;
  trayId: string | null;
  startMethod: string;
  indoorStartedOn: string | null;
  /** annual, perennial, or tree. */
  life: string;
  seasonYear: number;
  note: string | null;
  photo: string | null;
  plantedYear: number | null;
  rootstock: string | null;
  namedRootstocks: NamedRootstockDto[] | null;
  zoneMin: number;
  rootstockGrowth: RootstockGrowthDto | null;
  yearsToFruit: number | null;
  spacingFeet: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A transplant not yet in a bed, as the plan's waiting list shows it. */
export interface WaitingTransplantRow {
  id: string;
  plantId: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: string;
  status: string;
  bedId: string | null;
  spacingInches: number | null;
  startMethod: string;
  indoorStartedOn: string | null;
  layoutXInches: number | null;
  layoutYInches: number | null;
  waterIntervalDays: number | null;
  fertilizeIntervalDays: number | null;
}

/** A new planting. Where `seasonYear` is left out, it joins the current season. */
export interface NewPlanting {
  id?: string;
  gardenId: string;
  plantId: string;
  varietyId?: string | null;
  bedId: string | null;
  trayId?: string | null;
  plannedOn?: string | null;
  plantedOn: string | null;
  harvestedOn: string | null;
  startMethod?: string;
  indoorStartedOn?: string | null;
  clientMutationId?: string;
  life?: string;
  seasonYear?: number;
  note?: string | null;
  photo?: string | null;
  plantedYear?: number | null;
  rootstock?: string | null;
  yearsToFruit?: number | null;
  spacingFeet?: number | null;
}

/** A change to a planting; a field left out stays as it is. */
export interface PlantingChanges {
  plantId?: string;
  varietyId?: string | null;
  plannedOn?: string | null;
  plantedOn?: string | null;
  harvestedOn?: string | null;
  bedId?: string | null;
  trayId?: string | null;
  clientMutationId?: string;
  life?: string;
  note?: string | null;
  photo?: string | null;
  plantedYear?: number | null;
  rootstock?: string | null;
  yearsToFruit?: number | null;
  spacingFeet?: number | null;
}

/** One day's harvest of a planting. */
export interface HarvestRow {
  plantingId: string;
  /** `YYYY-MM-DD`. */
  harvestedOn: string;
  grams: number | null;
  count: number | null;
}

/** One day's harvest with its crop, for a season's totals. */
export interface SeasonHarvestRow extends HarvestRow {
  plantId: string;
  cropId: string | null;
  commonName: string;
  cultivar: string | null;
}

/** A plant already in a bed, for the placement rules. */
export interface Occupant {
  id: string;
  plantType: string;
}

/** Adds one planting: the only write a succession series makes. */
export interface PlantingWriter {
  insert(planting: NewPlanting): Promise<unknown>;
}

/** Where plantings and their harvests are kept. */
export interface PlantingStore extends PlantingWriter {
  /** A planting by id at any property, to tell a retried create from an id in use. */
  getById(id: string): Promise<{ gardenId: string } | null>;
  /** @returns `null` when the property has no such planting. */
  getInGarden(gardenId: string, id: string): Promise<PlantingRow | null>;
  /** @param seasonYear - Leave out for the current season. */
  listByGarden(
    gardenId: string,
    page: number,
    pageSize: number,
    seasonYear?: number,
  ): Promise<{ items: PlantingRow[]; totalCount: number; page: number; pageSize: number }>;
  listUnplacedTransplants(gardenId: string): Promise<WaitingTransplantRow[]>;
  occupants(bedId: string): Promise<Occupant[]>;
  /** @returns `null` when the property has no such planting. */
  update(gardenId: string, id: string, changes: PlantingChanges): Promise<unknown>;
  /** Keeps a planting in its bed but off the drawing. */
  clearLayoutCoords(gardenId: string, id: string): Promise<unknown>;
  /** @returns `false` when the property has no such planting. */
  delete(gardenId: string, id: string): Promise<boolean>;
  listHarvests(gardenId: string): Promise<HarvestRow[]>;
  listHarvestsForSeason(gardenId: string, seasonYear: number): Promise<SeasonHarvestRow[]>;
  /** The seasons with any harvests, newest first. */
  harvestSeasons(gardenId: string): Promise<number[]>;
  /** Adds a day's harvest; a second one on the same day adds to it. */
  logHarvest(
    plantingId: string,
    harvestedOn: string,
    grams: number | null,
    count: number | null,
  ): Promise<void>;
  deleteHarvest(plantingId: string, harvestedOn: string): Promise<void>;
  /** The property's own varieties, to pick from for a planting (#308). */
  listVarieties(gardenId: string): Promise<{ id: string; plantId: string; name: string }[]>;
  /** @returns `null` when the property has no such variety. */
  findVariety(gardenId: string, id: string): Promise<{ id: string; plantId: string } | null>;
}

/** One planting as the plantings export reads it. */
export interface PlantingExportRow {
  id: string;
  seasonYear: number;
  life: string;
  startMethod: string;
  plannedOn: string | null;
  indoorStartedOn: string | null;
  plantedOn: string | null;
  harvestedOn: string | null;
  plantedYear: number | null;
  rootstock: string | null;
  yearsToFruit: number | null;
  note: string | null;
  commonName: string;
  cultivar: string | null;
  species: string | null;
  areaName: string | null;
  bedName: string | null;
  trayName: string | null;
}

/** Every planting and harvest of a property, for export. */
export interface PlantingExportReader {
  listForExport(gardenId: string): Promise<PlantingExportRow[]>;
  listHarvests(gardenId: string): Promise<HarvestRow[]>;
}

// ---- Beds, areas, and trays ----------------------------------------------

/** A bed: its name, where it is, and how it grows. */
export interface BedRow {
  id: string;
  name: string;
  areaId: string;
  sun: string | null;
  site: string;
  station: string | null;
  mulch: string;
  createdAt: Date;
  updatedAt: Date;
}

/** A new bed. */
export interface NewBed {
  id?: string;
  gardenId: string;
  name: string;
  nameNormalized: string;
  originXInches: number;
  originYInches: number;
  lengthInches: number;
  widthInches: number;
  areaId: string;
  site?: string;
  station?: string | null;
  mulch?: string;
}

/** Reads a property's beds. */
export interface BedReader {
  /** @returns `null` when the property has no such bed. */
  getInGarden(gardenId: string, id: string): Promise<BedRow | null>;
  listByGarden(gardenId: string): Promise<BedRow[]>;
}

/**
 * Where beds are kept. A change returns the bed as it is now, or `null`
 * when the property has no such bed.
 */
export interface BedStore extends BedReader {
  /** A bed by id at any property, to tell a retried create from an id in use. */
  getById(id: string): Promise<(BedRow & { gardenId: string }) | null>;
  findByNormalizedName(gardenId: string, nameNormalized: string): Promise<BedRow | null>;
  insert(bed: NewBed): Promise<BedRow>;
  rename(
    gardenId: string,
    id: string,
    name: string,
    nameNormalized: string,
  ): Promise<BedRow | null>;
  setSite(
    gardenId: string,
    id: string,
    patch: { sun?: string | null; site?: string; mulch?: string },
  ): Promise<BedRow | null>;
  setArea(
    gardenId: string,
    id: string,
    areaId: string,
    station: string | null,
  ): Promise<BedRow | null>;
}

/** A typed area of the property. */
export interface AreaRow {
  id: string;
  name: string;
  kind: string;
}

/** Finds a property's first area of a kind. */
export interface AreaByKind {
  /** @returns `null` when the property has none. */
  findByKind(gardenId: string, kind: AreaKind): Promise<AreaRow | null>;
}

/** Reads a property's areas. */
export interface AreaReader extends AreaByKind {
  /** An area by id at any property. */
  getById(id: string): Promise<AreaRow | null>;
  listByGarden(gardenId: string): Promise<AreaRow[]>;
}

/** Finds an area of the property, so a bed or soil test cannot name another's. */
export interface AreaInGarden {
  /** @returns `null` when the property has no such area. */
  getInGarden(gardenId: string, id: string): Promise<AreaRow | null>;
}

/** Where a property's areas are kept. */
export interface AreaStore extends AreaByKind, AreaInGarden {
  listByGarden(gardenId: string): Promise<AreaRow[]>;
  findByName(gardenId: string, name: string): Promise<AreaRow | null>;
  /** Adds another area of a kind: the first takes the kind's name, later ones a number. */
  add(gardenId: string, kind: AreaKind): Promise<AreaRow>;
  /** The property's first area of a kind, added when it has none. */
  ensure(gardenId: string, kind: AreaKind): Promise<AreaRow>;
  /** @returns `null` when the property has no such area. */
  rename(gardenId: string, id: string, name: string): Promise<AreaRow | null>;
  /** @returns `false` when the property has no such area. */
  delete(gardenId: string, id: string): Promise<boolean>;
}

/** A seed-starting tray in a greenhouse. */
export interface TrayRow {
  id: string;
  areaId: string;
  name: string;
}

/** The greenhouse's tray of that name, added when it has none. */
export interface TrayOpener {
  open(gardenId: string, areaId: string, name: string): Promise<TrayRow>;
}

/** Where a property's trays are kept. */
export interface TrayStore extends TrayOpener {
  listByGarden(gardenId: string): Promise<TrayRow[]>;
}

/** Trays, with a lookup so a planting cannot name another property's tray. */
export interface PlantingTrays extends TrayStore {
  /** @returns `null` when the property has no such tray. */
  getInGarden(gardenId: string, id: string): Promise<TrayRow | null>;
}

/** What deleting a bed writes, inside one transaction. */
export interface BedDeleteWrites {
  plantings: {
    deleteDirectSeedInBed(gardenId: string, bedId: string): Promise<void>;
    /** Takes the bed's transplants out of it; they wait to be placed again. */
    unassignTransplantsInBed(gardenId: string, bedId: string): Promise<void>;
    /** Puts every waiting transplant with no tray into this one. */
    assignLooseTransplants(gardenId: string, trayId: string): Promise<void>;
  };
  beds: {
    /** @returns `false` when the property has no such bed. */
    delete(gardenId: string, id: string): Promise<boolean>;
  };
  areas: AreaByKind;
  trays: TrayOpener;
}

// ---- Soil tests and seasons ----------------------------------------------

/** Where soil tests are kept, by the area or bed they are of. */
export interface SoilTestStore {
  insert(owner: SoilTestOwner, test: SoilTestCreateDto): Promise<SoilTestDto>;
  /** @returns `false` when the owner has no such test. */
  delete(owner: SoilTestOwner, id: string): Promise<boolean>;
  /** @returns `null` when the owner has no tests left. */
  latestFor(owner: SoilTestOwner): Promise<SoilTestDto | null>;
}

/** A property's seasons and the companion pairs its household adds. */
export interface SeasonRecords {
  snapshot(gardenId: string): Promise<SeasonDto>;
  /** Closes the open season and opens the next. */
  close(gardenId: string): Promise<unknown>;
  addPair(pair: {
    gardenId: string;
    plantId: string;
    otherPlantId: string;
    kind: string;
    reason: string;
  }): Promise<void>;
}
