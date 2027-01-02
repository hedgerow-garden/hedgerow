import type {
  CareKind,
  CropCoefficientsDto,
  PlantStatus,
  PlantType,
  ReminderItemDto,
  ReminderUrgency,
} from '@hedgerow/shared-types';
import { addIsoDateDays, diffIsoDateDays } from '@hedgerow/shared-types';
import { waterDue, type DayWater } from './water-balance';

export interface DerivePlantingInput {
  plantingId: string;
  plantId: string;
  commonName: string;
  species: string;
  cultivar: string | null;
  plantType: PlantType;
  status: PlantStatus;
  /** The day it is meant to be sown or planted out; only a planned planting has a Sow task. */
  plannedOn?: string | null;
  /** The day it was really sown or planted out (ADR 0040); care starts from it. */
  plantedOn: string | null;
  harvestedOn: string | null;
  daysToMaturity: number | null;
  waterIntervalDays: number | null;
  fertilizeIntervalDays: number | null;
  bedId?: string | null;
  bedName?: string | null;
  /**
   * Set for a planting in a bed whose crop has coefficients: watering then
   * follows the water balance (ADR 0035) instead of `waterIntervalDays`.
   */
  water?: { kc: CropCoefficientsDto; annual: boolean; factor: number } | null;
}

export interface DeriveEventInput {
  plantingId: string;
  kind: CareKind;
  occurrenceOn: string;
  /** The day the member completed or dismissed it, when known. */
  recordedOn?: string;
}

/** The last day watering was dealt with: done, or dismissed as not needed. */
function lastWateredOn(events: DeriveEventInput[]): string | null {
  let last: string | null = null;
  for (const event of events) {
    const day = event.recordedOn ?? event.occurrenceOn;
    if (!last || day > last) last = day;
  }
  return last;
}

function urgency(dueOn: string, asOf: string): ReminderUrgency {
  if (dueOn < asOf) return 'overdue';
  if (dueOn === asOf) return 'dueToday';
  return 'upcoming';
}

/**
 * When a repeating task is next due: `intervalDays` after the last time it was
 * done, else on the planting day or the latest whole interval after it up to
 * `asOf`.
 */
export function openRepeatingDueOn(
  plantedOn: string,
  intervalDays: number,
  asOf: string,
  cursor: DeriveEventInput | undefined,
): string {
  if (cursor) {
    return addIsoDateDays(cursor.occurrenceOn, intervalDays);
  }
  if (plantedOn > asOf) {
    return plantedOn;
  }
  const daysSince = diffIsoDateDays(plantedOn, asOf);
  const n = Math.floor(daysSince / intervalDays);
  return addIsoDateDays(plantedOn, n * intervalDays);
}

/**
 * The most recent care event, by the day it counted for.
 *
 * @returns `undefined` when there are none.
 */
export function greatestCursor(events: DeriveEventInput[]): DeriveEventInput | undefined {
  if (events.length === 0) return undefined;
  return [...events].sort((a, b) => b.occurrenceOn.localeCompare(a.occurrenceOn))[0];
}

/** One task of a planting's, with its urgency as of `asOf`. */
function plantingItem(
  planting: DerivePlantingInput,
  asOf: string,
  { kind, dueOn, intervalDays }: { kind: CareKind; dueOn: string; intervalDays: number | null },
): ReminderItemDto {
  return {
    plantingId: planting.plantingId,
    kind,
    dueOn,
    urgency: urgency(dueOn, asOf),
    intervalDays,
    plantId: planting.plantId,
    commonName: planting.commonName,
    species: planting.species,
    cultivar: planting.cultivar,
    plantType: planting.plantType,
    status: planting.status,
    required: true,
    rainNote: null,
    bedId: planting.bedId ?? null,
    bedName: planting.bedName ?? null,
  };
}

/**
 * Every planting's care tasks as of `asOf` (YYYY-MM-DD), each due, overdue, or
 * upcoming, taking the care events already recorded into account. Watering
 * follows the water balance where the weather and the crop's coefficients allow
 * (ADR 0035), else fixed intervals.
 */
export function deriveReminders(
  plantings: DerivePlantingInput[],
  events: DeriveEventInput[],
  asOf: string,
  /** Evapotranspiration and rain by day; without it, watering follows fixed intervals. */
  weather: Record<string, DayWater> | null = null,
): ReminderItemDto[] {
  const eventsByPlanting = new Map<string, DeriveEventInput[]>();
  for (const event of events) {
    const list = eventsByPlanting.get(event.plantingId) ?? [];
    list.push(event);
    eventsByPlanting.set(event.plantingId, list);
  }
  return plantings.flatMap((planting) => {
    const plantingEvents = eventsByPlanting.get(planting.plantingId) ?? [];
    return [
      ...sowItems(planting, plantingEvents, asOf),
      ...harvestItems(planting, plantingEvents, asOf),
      ...waterItems(planting, plantingEvents, asOf, weather),
      ...fertilizeItems(planting, plantingEvents, asOf),
    ];
  });
}

/**
 * A planned planting's one task (ADR 0040): sow it. Marking the task done
 * marks it planted; dismissing it hides this date until the plan moves.
 */
function sowItems(
  planting: DerivePlantingInput,
  events: DeriveEventInput[],
  asOf: string,
): ReminderItemDto[] {
  const plannedOn = planting.plannedOn;
  if (!plannedOn || planting.plantedOn || planting.harvestedOn) return [];
  if (events.some((e) => e.kind === 'sow' && e.occurrenceOn === plannedOn)) return [];
  return [plantingItem(planting, asOf, { kind: 'sow', dueOn: plannedOn, intervalDays: null })];
}

/** Harvest at maturity, until one is recorded. */
function harvestItems(
  planting: DerivePlantingInput,
  events: DeriveEventInput[],
  asOf: string,
): ReminderItemDto[] {
  const days = planting.daysToMaturity;
  if (planting.harvestedOn || !planting.plantedOn || days == null || days <= 0) return [];
  if (events.some((e) => e.kind === 'harvest')) return [];
  return [
    plantingItem(planting, asOf, {
      kind: 'harvest',
      dueOn: addIsoDateDays(planting.plantedOn, days),
      intervalDays: null,
    }),
  ];
}

/** Watering: by the water balance where it can be worked out, else a fixed interval. */
function waterItems(
  planting: DerivePlantingInput,
  events: DeriveEventInput[],
  asOf: string,
  weather: Record<string, DayWater> | null,
): ReminderItemDto[] {
  const plantedOn = planting.plantedOn;
  if (!plantedOn) return [];
  const waterEvents = events.filter((e) => e.kind === 'water');
  const balance =
    planting.water && weather && !planting.harvestedOn
      ? waterDue(
          { plantedOn, lastWateredOn: lastWateredOn(waterEvents), ...planting.water },
          weather,
          asOf,
        )
      : null;
  // The soil holds enough water through the forecast.
  if (balance === 'not-due') return [];
  if (balance) {
    return [
      {
        ...plantingItem(planting, asOf, {
          kind: 'water',
          dueOn: balance.dueOn,
          intervalDays: null,
        }),
        deficitMm: balance.deficitMm,
      },
    ];
  }
  return repeatingItems(planting, waterEvents, asOf, {
    kind: 'water',
    interval: planting.waterIntervalDays,
  });
}

/** Feeding at the crop's interval. */
function fertilizeItems(
  planting: DerivePlantingInput,
  events: DeriveEventInput[],
  asOf: string,
): ReminderItemDto[] {
  const fed = events.filter((e) => e.kind === 'fertilize');
  return repeatingItems(planting, fed, asOf, {
    kind: 'fertilize',
    interval: planting.fertilizeIntervalDays,
  });
}

/** A task that repeats every `interval` days from planting; none without an interval. */
function repeatingItems(
  planting: DerivePlantingInput,
  events: DeriveEventInput[],
  asOf: string,
  { kind, interval }: { kind: 'water' | 'fertilize'; interval: number | null | undefined },
): ReminderItemDto[] {
  if (!planting.plantedOn || interval == null || interval <= 0) return [];
  const dueOn = openRepeatingDueOn(planting.plantedOn, interval, asOf, greatestCursor(events));
  return [plantingItem(planting, asOf, { kind, dueOn, intervalDays: interval })];
}
