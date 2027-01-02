import { gardenAccess, rootstockCropCoefficients } from '@hedgerow/shared-types';
import type {
  CareAction,
  CareKind,
  CatalogPestDto,
  NamedRootstockDto,
  ReminderListDto,
  RootstockCropCoefficientsDto,
} from '@hedgerow/shared-types';
import { deriveReminders } from './derive';
import { deriveScoutTasks } from './derive-scout';
import { applyRainCover } from './rain-cover';
import { bedWaterFactor, type DayWater } from './water-balance';
import { sortReminders } from './sort';
import { CARE_ERRORS } from './domain-error';
import { isIsoDate } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';

export interface ReminderPlantingReader {
  listAllForReminders(gardenId: string): Promise<
    Array<{
      id: string;
      plantId: string;
      /** The dataset crop, whose pests a Scout task names (ADR 0046). */
      cropId?: string | null;
      commonName: string;
      species: string;
      cultivar: string | null;
      plantType: string;
      status: string;
      plannedOn?: string | null;
      plantedOn: string | null;
      harvestedOn: string | null;
      daysToMaturity: number | null;
      waterIntervalDays: number | null;
      fertilizeIntervalDays: number | null;
      bedId?: string | null;
      bedName?: string | null;
      /** The member who looks after the bed, and their name (#306). */
      assigneeId?: string | null;
      assigneeName?: string | null;
      /** For watering by water balance (ADR 0035). */
      life?: string | null;
      bedSun?: string | null;
      bedMulch?: string | null;
      kcInitial?: number | null;
      kcMid?: number | null;
      kcEnd?: number | null;
      stageDaysInitial?: number | null;
      stageDaysDevelopment?: number | null;
      stageDaysMid?: number | null;
      stageDaysLate?: number | null;
      /** A tree's rootstock, by name, picks its class's coefficients (#390). */
      rootstock?: string | null;
      namedRootstocks?: NamedRootstockDto[] | null;
      rootstockCropCoefficients?: RootstockCropCoefficientsDto | null;
    }>
  >;
  getInGarden(gardenId: string, plantingId: string): Promise<{ id: string } | null>;
}

export interface CareEventWriter {
  listForGarden(gardenId: string): Promise<
    Array<{
      plantingId: string;
      kind: CareKind;
      occurrenceOn: string;
      recordedOn?: string;
    }>
  >;
  /** Records what was done with one task; `doneBy` is the member who did it or dismissed it. */
  upsert(event: {
    plantingId: string;
    kind: CareKind;
    occurrenceOn: string;
    action: CareAction;
    doneBy: string;
  }): Promise<void>;
  remove?(plantingId: string, kind: CareKind, occurrenceOn: string): Promise<void>;
}

/** One task on the list: a planting's (or, for Scout, a bed's) kind of care on its day. */
export interface ReminderTaskRef {
  /** The planting; for a Scout task, the bed (ADR 0046). */
  plantingId: string;
  kind: CareKind;
  /** `YYYY-MM-DD`. */
  dueOn: string;
}

/**
 * What a bed's weekly Scout task needs.
 *
 * @see ADR 0046
 */
export interface ScoutingSources {
  /** The pests of any of these crops. */
  pests(cropIds: string[]): Promise<CatalogPestDto[]>;
  /** The property's country (ISO 3166-1 alpha-2), when known. */
  country(gardenId: string): Promise<string | null>;
  bedInGarden(gardenId: string, bedId: string): Promise<boolean>;
  listForGarden(gardenId: string): Promise<Array<{ bedId: string; occurrenceOn: string }>>;
  /** @param doneBy - The member who did it or dismissed it. */
  upsert(bedId: string, occurrenceOn: string, action: CareAction, doneBy: string): Promise<void>;
  remove(bedId: string, occurrenceOn: string): Promise<void>;
  /**
   * Pests marked not a problem at the property.
   *
   * @returns Catalog pest ids.
   * @see ADR 0047
   */
  ignored(gardenId: string): Promise<string[]>;
  ignore(gardenId: string, pestId: string): Promise<void>;
  restore(gardenId: string, pestId: string): Promise<void>;
  /** The ids and names of these pests that the catalog holds. */
  names(pestIds: string[]): Promise<Array<{ id: string; name: string }>>;
}

/** What {@link CareReminderService} reads and writes through, by name. */
export interface CareReminderServiceDeps {
  memberships: MembershipReader;
  plantings: ReminderPlantingReader;
  events: CareEventWriter;
  /** A property's evapotranspiration and rain by day; null when it has no location or the weather cannot be read. */
  weather: (gardenId: string, asOf: string) => Promise<Record<string, DayWater> | null>;
  scouting: ScoutingSources;
}

/**
 * A property's care tasks for a member: water, feed, harvest, and scout,
 * derived from its plantings, the weather, and what was done. Completing,
 * undoing, and dismissing record a care event.
 */
export class CareReminderService {
  constructor(private readonly deps: CareReminderServiceDeps) {}

  async list(gardenId: string, userId: string, asOf: string): Promise<ReminderListDto> {
    if (!isIsoDate(asOf)) {
      throw CARE_ERRORS.dateRequired();
    }
    const membership = await this.deps.memberships.get(gardenId, userId);
    if (!membership) {
      throw CARE_ERRORS.gardenNotFound();
    }

    const rows = await this.deps.plantings.listAllForReminders(gardenId);
    const eventRows = await this.deps.events.listForGarden(gardenId);

    const plantings = rows.map((row) => ({
      plantingId: row.id,
      plantId: row.plantId,
      commonName: row.commonName,
      species: row.species,
      cultivar: row.cultivar,
      plantType: row.plantType as ReminderListDto['items'][0]['plantType'],
      status: row.status as ReminderListDto['items'][0]['status'],
      plannedOn: row.plannedOn ?? null,
      plantedOn: row.plantedOn,
      harvestedOn: row.harvestedOn,
      daysToMaturity: row.daysToMaturity,
      waterIntervalDays: row.waterIntervalDays,
      fertilizeIntervalDays: row.fertilizeIntervalDays,
      bedId: row.bedId ?? null,
      bedName: row.bedName ?? null,
      water: waterInput(row),
    }));

    // A forecast that cannot be read means fixed intervals, never a failed list.
    const weather = await this.deps.weather(gardenId, asOf).catch(() => null);
    const rain = weather
      ? Object.fromEntries(Object.entries(weather).map(([day, w]) => [day, w.rainMm]))
      : null;
    const items = withAssignees(
      sortReminders([
        ...applyRainCover(deriveReminders(plantings, eventRows, asOf, weather), rain),
        ...(await this.scoutTasks(gardenId, rows, asOf)),
      ]),
      rows,
    );

    const ignored = await this.deps.scouting.ignored(gardenId);
    return {
      gardenId,
      asOf,
      myRole: membership.role as ReminderListDto['myRole'],
      items,
      outlookOn: weather ? asOf : null,
      ignoredPests: await this.deps.scouting.names(ignored),
    };
  }

  async complete(gardenId: string, userId: string, task: ReminderTaskRef): Promise<void> {
    await this.recordAction(gardenId, userId, task, 'completed');
  }

  async undo(
    gardenId: string,
    userId: string,
    { plantingId, kind, dueOn }: ReminderTaskRef,
  ): Promise<void> {
    if (!isIsoDate(dueOn)) throw CARE_ERRORS.dateRequired();
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      CARE_ERRORS.viewerReminders,
    );
    if (kind === 'scout') {
      if (!(await this.deps.scouting.bedInGarden(gardenId, plantingId))) {
        throw CARE_ERRORS.plantingNotFound();
      }
      await this.deps.scouting.remove(plantingId, dueOn);
      return;
    }
    const planting = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!planting) throw CARE_ERRORS.plantingNotFound();
    if (typeof this.deps.events.remove === 'function') {
      await this.deps.events.remove(plantingId, kind, dueOn);
    }
  }

  async dismiss(gardenId: string, userId: string, task: ReminderTaskRef): Promise<void> {
    await this.recordAction(gardenId, userId, task, 'dismissed');
  }

  private async recordAction(
    gardenId: string,
    userId: string,
    { plantingId, kind, dueOn }: ReminderTaskRef,
    action: CareAction,
  ): Promise<void> {
    if (!isIsoDate(dueOn)) {
      throw CARE_ERRORS.dateRequired();
    }
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      CARE_ERRORS.viewerReminders,
    );

    // A Scout task is the bed's (ADR 0046).
    if (kind === 'scout') {
      if (!(await this.deps.scouting.bedInGarden(gardenId, plantingId))) {
        throw CARE_ERRORS.plantingNotFound();
      }
      await this.deps.scouting.upsert(plantingId, dueOn, action, userId);
      return;
    }

    const planting = await this.deps.plantings.getInGarden(gardenId, plantingId);
    if (!planting) {
      throw CARE_ERRORS.plantingNotFound();
    }

    await this.deps.events.upsert({
      plantingId,
      kind,
      occurrenceOn: dueOn,
      action,
      doneBy: userId,
    });
  }

  /**
   * Marks a pest not a problem at this property, so its Scout tasks there
   * leave it out, or names it again.
   *
   * @param restore - Names the pest again instead.
   * @throws `NOT_FOUND` for a non-member; `FORBIDDEN` for a viewer.
   * @see ADR 0047
   */
  async ignorePest(gardenId: string, userId: string, pestId: string, restore = false) {
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      CARE_ERRORS.viewerReminders,
    );
    if (restore) {
      await this.deps.scouting.restore(gardenId, pestId);
      return;
    }
    if ((await this.deps.scouting.names([pestId])).length === 0) throw CARE_ERRORS.pestNotFound();
    await this.deps.scouting.ignore(gardenId, pestId);
  }

  /** Each bed's weekly Scout task, naming the pests to look for. */
  private async scoutTasks(gardenId: string, rows: ReminderRow[], asOf: string) {
    const inBeds = rows.flatMap((row) =>
      row.bedId && row.cropId
        ? [
            {
              bedId: row.bedId,
              bedName: row.bedName ?? '',
              cropId: row.cropId,
              plantedOn: row.plantedOn,
              harvestedOn: row.harvestedOn,
              annual: !row.life || row.life === 'annual',
              stageDays: stageDaysOf(row),
            },
          ]
        : [],
    );
    if (!inBeds.length) return [];
    const [pests, country, events, ignored] = await Promise.all([
      this.deps.scouting.pests([...new Set(inBeds.map((p) => p.cropId))]),
      this.deps.scouting.country(gardenId),
      this.deps.scouting.listForGarden(gardenId),
      this.deps.scouting.ignored(gardenId),
    ]);
    const named = pests.filter((p) => !ignored.includes(p.id));
    return deriveScoutTasks({ plantings: inBeds, pests: named, country, events, asOf });
  }
}

type ReminderRow = Awaited<ReturnType<ReminderPlantingReader['listAllForReminders']>>[number];

/** Labels each task in an assigned bed with the member who looks after it (#306). */
function withAssignees(items: ReminderListDto['items'], rows: ReminderRow[]) {
  const byBed = new Map(
    rows.flatMap((row) =>
      row.bedId && row.assigneeId
        ? [[row.bedId, { userId: row.assigneeId, name: row.assigneeName ?? '' }] as const]
        : [],
    ),
  );
  return items.map((item) => {
    const assignee = item.bedId ? byBed.get(item.bedId) : undefined;
    return assignee ? { ...item, assignee } : item;
  });
}

/**
 * A planting in a bed whose crop has coefficients waters by the water balance,
 * with its rootstock class's coefficients where the catalog gives them.
 */
function waterInput(row: ReminderRow) {
  if (!row.bedId) return null;
  const cropKc =
    row.kcInitial != null && row.kcMid != null && row.kcEnd != null
      ? { initial: row.kcInitial, mid: row.kcMid, end: row.kcEnd, stageDays: stageDaysOf(row) }
      : null;
  const kc = rootstockCropCoefficients({ ...row, cropCoefficients: cropKc }, row.rootstock);
  if (!kc) return null;
  return {
    kc,
    annual: !row.life || row.life === 'annual',
    factor: bedWaterFactor(row.bedSun, row.bedMulch),
  };
}

/** The crop's FAO stage lengths, when the dataset has all four. */
function stageDaysOf(row: ReminderRow) {
  return row.stageDaysInitial && row.stageDaysDevelopment && row.stageDaysMid && row.stageDaysLate
    ? {
        initial: row.stageDaysInitial,
        development: row.stageDaysDevelopment,
        mid: row.stageDaysMid,
        late: row.stageDaysLate,
      }
    : null;
}
