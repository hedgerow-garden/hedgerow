import {
  allowsPlant,
  rootstockChoice,
  bedAreaKind,
  type AreaKind,
  type BedPestDto,
  type BedStation,
  type CompanionPairDto,
  type LayoutFlagDto,
  type NamedRootstockDto,
  type PriorCropDto,
  type SoilPhDto,
  type SoilTestDto,
} from '@hedgerow/shared-types';
import { phAdvice, testForBed } from './soil-advice';
import { rootstockHardinessNote } from './tree-bed';

export type NoteBed = {
  id: string;
  sun?: string | null;
  station?: BedStation | null;
  areaId?: string | null;
  areaKind?: AreaKind;
  soilTest?: SoilTestDto | null;
};
export type NotePlanting = {
  id: string;
  plantId?: string;
  commonName?: string;
  plantType?: string;
  family?: string | null;
  cropId?: string | null;
  sunRequirements?: string | null;
  spacingInches: number | null;
  spacingFeet?: number | null;
  soilPh?: SoilPhDto | null;
  rootstock?: string | null;
  namedRootstocks?: NamedRootstockDto[] | null;
  zoneMin?: number | null;
  placement: { bedId: string } | null;
};

/**
 * Free-text sun ("Full sun", "part shade") as full, part, or shade.
 *
 * @returns `null` when it is empty or says none of them.
 */
export function normalizeSun(value: string | null | undefined): 'full' | 'part' | 'shade' | null {
  if (!value) return null;
  const text = value.toLowerCase();
  if (text.includes('part')) return 'part';
  if (text.includes('shade')) return 'shade';
  if (text.includes('full')) return 'full';
  return null;
}

/**
 * Whether a bed's sun and a plant's needs clearly differ: full against shade.
 * Part sun, or either one unknown, never disagrees.
 */
export function sunDisagrees(
  bedSun: string | null | undefined,
  plantSun: string | null | undefined,
): boolean {
  const bed = normalizeSun(bedSun);
  const plant = normalizeSun(plantSun);
  if (!bed || !plant || bed === 'part' || plant === 'part') return false;
  return bed !== plant;
}

/**
 * A planting's spacing: a tree's own, in feet, wins over the catalog's.
 *
 * @param spacingFeet - The tree's own spacing, in feet; ignored unless above 0.
 * @param catalogInches - The crop's catalog spacing, in inches.
 * @returns Inches; `null` when neither is known.
 */
export function spacingInchesFor(
  spacingFeet: number | null | undefined,
  catalogInches: number | null,
): number | null {
  if (spacingFeet != null && spacingFeet > 0) return Math.round(spacingFeet * 12);
  return catalogInches;
}

/**
 * Advice on the plan, never blocking (principle VIII): sun, rotation after last
 * year's crops, pests seen in a bed, companions, soil pH, and a tree's
 * rootstock too tender for the property, one flag per planting and reason.
 *
 * @param input - The plan, with the property's USDA `hardinessZone` (null when
 *   not set).
 */
export function placementNotes(input: {
  beds: NoteBed[];
  plantings: NotePlanting[];
  priorCrops?: PriorCropDto[];
  pestHistory?: BedPestDto[];
  pairs?: CompanionPairDto[];
  areaSoilTests?: SoilTestDto[];
  hardinessZone?: number | null;
}): LayoutFlagDto[] {
  const beds: BedFacts = {
    sun: new Map(input.beds.map((bed) => [bed.id, bed.sun ?? null])),
    area: new Map(input.beds.map((bed) => [bed.id, bedAreaKind(bed)])),
    ph: new Map(
      input.beds.map((bed) => [bed.id, testForBed(bed, input.areaSoilTests)?.ph ?? null]),
    ),
  };
  const placed: PlacedPlanting[] = input.plantings.flatMap(({ placement, plantId, ...p }) =>
    placement && plantId ? [{ ...p, placement, plantId }] : [],
  );
  return [
    ...placed.flatMap((planting) => bedNotes(planting, beds, input.priorCrops ?? [])),
    ...companionNotes(placed, input.plantings, input.pairs ?? []),
    ...pestNotes(placed, input.pestHistory ?? []),
    ...hardinessNotes(placed, input.hardinessZone),
  ];
}

/** A planting on the plan: it has a bed and a catalog plant. */
type PlacedPlanting = NotePlanting & {
  placement: NonNullable<NotePlanting['placement']>;
  plantId: string;
};

/** What the notes read about each bed, by bed id. */
interface BedFacts {
  sun: Map<string, string | null>;
  area: Map<string, ReturnType<typeof bedAreaKind>>;
  ph: Map<string, number | null>;
}

/** One flag of advice on one planting. */
const note = (kind: LayoutFlagDto['kind'], planting: PlacedPlanting, message: string) => ({
  kind,
  plantingIds: [planting.id],
  blocking: false,
  message,
});

/** Sun, area type, soil pH, and rotation advice on one planting in its bed. */
function bedNotes(
  planting: PlacedPlanting,
  beds: BedFacts,
  priorCrops: PriorCropDto[],
): LayoutFlagDto[] {
  const bedId = planting.placement.bedId;
  const name = planting.commonName ?? 'Plant';
  const notes: LayoutFlagDto[] = [];
  if (sunDisagrees(beds.sun.get(bedId), planting.sunRequirements)) {
    notes.push(note('sun', planting, `${name} wants different sun than this bed`));
  }
  // Placing it there now would be refused (a catalog update changed the
  // plant's type); a saved planting is flagged, never blocked or removed.
  if (planting.plantType && !allowsPlant(beds.area.get(bedId) ?? 'vegetable', planting.plantType)) {
    notes.push(note('area', planting, `${name} no longer suits this bed`));
  }
  const soil = phAdvice(name, beds.ph.get(bedId), planting.soilPh);
  if (soil) notes.push(note('soil', planting, soil));
  const repeat = rotationAdvice(
    planting,
    priorCrops.filter((crop) => crop.bedId === bedId),
  );
  if (repeat) notes.push(note('repeat', planting, repeat));
  return notes;
}

/** The same plant, or another of its family, in this bed last year; `null` when neither. */
function rotationAdvice(planting: PlacedPlanting, lastYear: PriorCropDto[]): string | null {
  const name = planting.commonName ?? 'Plant';
  if (lastYear.some((crop) => crop.plantId === planting.plantId)) {
    return `${name} grew in this bed last year`;
  }
  const family = planting.family;
  const kin = family ? lastYear.find((crop) => crop.family === family) : undefined;
  return kin && family
    ? `${name}: ${kin.commonName} (${family.toLowerCase()}) grew in this bed last year`
    : null;
}

/** One flag per companion pair whose two plants share a bed, however often listed. */
function companionNotes(
  placed: PlacedPlanting[],
  plantings: NotePlanting[],
  pairs: CompanionPairDto[],
): LayoutFlagDto[] {
  const names = new Map(
    plantings.flatMap((p) => (p.plantId ? [[p.plantId, p.commonName ?? 'Plant'] as const] : [])),
  );
  const seen = new Set<string>();
  const flags: LayoutFlagDto[] = [];
  for (const pair of pairs) {
    const key = [pair.plantId, pair.otherPlantId].sort().join(':') + ':' + pair.kind;
    if (seen.has(key) || !sharesABed(placed, pair)) continue;
    seen.add(key);
    const left = pair.plantName || names.get(pair.plantId) || 'Plant';
    const right = pair.otherName || names.get(pair.otherPlantId) || 'Plant';
    flags.push({
      kind: 'companion',
      plantingIds: placed
        .filter((p) => p.plantId === pair.plantId || p.plantId === pair.otherPlantId)
        .map((p) => p.id),
      blocking: false,
      message: `${left} ${pair.kind} ${right}${pair.reason ? ` — ${pair.reason}` : ''}`,
    });
  }
  return flags;
}

/** Whether a pair's two plants have plantings in one bed. */
function sharesABed(placed: PlacedPlanting[], pair: CompanionPairDto): boolean {
  return placed.some((a) => {
    if (a.plantId !== pair.plantId && a.plantId !== pair.otherPlantId) return false;
    const otherId = a.plantId === pair.plantId ? pair.otherPlantId : pair.plantId;
    return placed.some(
      (b) => b.plantId === otherId && b.placement.bedId === a.placement.bedId && b.id !== a.id,
    );
  });
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Next season's pest advice (ADR 0051, decision 6): a planting whose crop a
 * pest attacks, in a bed where that pest was seen the season before. Advice,
 * never a block.
 */
function pestNotes(placed: NotePlanting[], history: BedPestDto[]): LayoutFlagDto[] {
  const flags: LayoutFlagDto[] = [];
  for (const planting of placed) {
    if (!planting.cropId || !planting.placement) continue;
    for (const pest of history) {
      if (pest.bedId !== planting.placement.bedId || !pest.crops.includes(planting.cropId)) {
        continue;
      }
      const month = MONTHS[Number(pest.seenOn.slice(5, 7)) - 1];
      flags.push({
        kind: 'pest',
        plantingIds: [planting.id],
        blocking: false,
        message: `${planting.commonName ?? 'Plant'}: ${pest.pestName} seen in this bed last ${month}; protect it early, or grow something else here`,
      });
    }
  }
  return flags;
}

/** A tree placed on the plan whose rootstock the property is too cold for (#395). */
function hardinessNotes(
  placed: NotePlanting[],
  propertyZone: number | null | undefined,
): LayoutFlagDto[] {
  return placed.flatMap((planting) => {
    const message = rootstockHardinessNote({
      name: planting.commonName ?? 'Plant',
      choice: rootstockChoice(planting, planting.rootstock),
      cropZoneMin: planting.zoneMin,
      propertyZone,
    });
    return message
      ? [{ kind: 'hardiness' as const, plantingIds: [planting.id], blocking: false, message }]
      : [];
  });
}
