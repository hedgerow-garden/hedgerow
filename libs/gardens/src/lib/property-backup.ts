import { randomUUID } from 'node:crypto';
import {
  domainError,
  exportFilename,
  propertyBackupSchema,
  type PropertyBackupDto,
  type RestoreResultDto,
} from '@hedgerow/shared-types';
import {
  type GardenMembershipRepository,
  type GardenRepository,
  type PropertyBackupRepository,
} from '@hedgerow/plant-catalog-data';
import { isIntegrityViolation } from '@hedgerow/database';
import { restoreRows } from './restore-rows';

type Read = NonNullable<Awaited<ReturnType<PropertyBackupRepository['read']>>>;

const monthDay = (month: number | null, day: number | null) =>
  month !== null && day !== null ? { month, day } : null;
const iso = (at: Date | null) => at?.toISOString() ?? null;

/** A property read from the database as its backup file. */
function toBackup(r: Read, now: Date): PropertyBackupDto {
  const g = r.garden;
  return {
    format: 'hedgerow-property-backup',
    version: 1,
    exportedAt: now.toISOString(),
    property: {
      name: g.name,
      notes: g.notes,
      hardinessZone: g.hardinessZone,
      lastFrost: monthDay(g.lastFrostMonth, g.lastFrostDay),
      firstFrost: monthDay(g.firstFrostMonth, g.firstFrostDay),
      lateLastFrost: monthDay(g.lateLastFrostMonth, g.lateLastFrostDay),
      earlyFirstFrost: monthDay(g.earlyFirstFrostMonth, g.earlyFirstFrostDay),
      monthlyMeanC: g.monthlyMeanC,
      lengthInches: g.lengthInches,
      widthInches: g.widthInches,
      place:
        g.latitude === null && g.formattedAddress === null
          ? null
          : {
              formattedAddress: g.formattedAddress,
              latitude: g.latitude,
              longitude: g.longitude,
              placeId: g.placeId,
              countryCode: g.countryCode,
            },
    },
    seasons: r.seasons.map((s) => ({
      year: s.year,
      status: s.status === 'closed' ? 'closed' : 'open',
      closedAt: iso(s.closedAt),
    })),
    areas: r.areas.map((a) => ({ id: a.id, name: a.name, kind: a.kind as 'vegetable' })),
    trays: r.trays.map((t) => ({ id: t.id, areaId: t.areaId, name: t.name })),
    beds: r.beds.map((b) => ({
      id: b.id,
      areaId: b.areaId,
      name: b.name,
      originXInches: b.originXInches,
      originYInches: b.originYInches,
      lengthInches: b.lengthInches,
      widthInches: b.widthInches,
      orientation: b.orientation,
      sun: b.sun,
      site: b.site,
      station: b.station,
      mulch: b.mulch,
    })),
    shapes: r.shapes.map((s) => ({
      name: s.name,
      originXInches: s.originXInches,
      originYInches: s.originYInches,
      lengthInches: s.lengthInches,
      widthInches: s.widthInches,
    })),
    plantings: r.plantings.map(({ planting: x, varietyKey, commonName, cultivar }) => ({
      id: x.id,
      plant: { varietyKey, name: cultivar ? `${commonName} (${cultivar})` : commonName },
      bedId: x.bedId,
      trayId: x.trayId,
      plannedOn: x.plannedOn,
      plantedOn: x.plantedOn,
      harvestedOn: x.harvestedOn,
      layoutXInches: x.layoutXInches,
      layoutYInches: x.layoutYInches,
      startMethod: x.startMethod === 'transplant' ? 'transplant' : 'direct_seed',
      indoorStartedOn: x.indoorStartedOn,
      seasonYear: x.seasonYear,
      life: x.life as 'annual',
      note: x.note,
      // A photo cleared by an edit can be stored as '': the file says no photo.
      photo: x.photo || null,
      plantedYear: x.plantedYear,
      rootstock: x.rootstock,
      yearsToFruit: x.yearsToFruit,
      spacingFeet: x.spacingFeet,
      createdAt: x.createdAt.toISOString(),
    })),
    harvests: r.harvests.map((h) => ({
      plantingId: h.plantingId,
      harvestedOn: h.harvestedOn,
      grams: h.grams,
      count: h.count,
    })),
    careEvents: r.careEvents.map((e) => ({
      plantingId: e.plantingId,
      kind: e.kind as 'water',
      occurrenceOn: e.occurrenceOn,
      action: e.action as 'completed',
    })),
    scoutEvents: r.scoutEvents.map((e) => ({
      bedId: e.bedId,
      occurrenceOn: e.occurrenceOn,
      action: e.action as 'completed',
    })),
    ignoredPests: r.ignoredPests.map((x) => x.pestId),
    soilTests: r.soilTests.map((s) => ({
      areaId: s.areaId,
      bedId: s.bedId,
      testedOn: s.testedOn,
      lab: s.lab,
      ph: s.ph,
      organicMatterPct: s.organicMatterPct,
      nitrogen: s.nitrogen,
      phosphorus: s.phosphorus,
      potassium: s.potassium,
      recommendations: s.recommendations,
    })),
    pests: r.pests.map((x) => ({ id: x.id, name: x.name, crops: x.crops })),
    pestSightings: r.pestSightings.map((s) => ({
      bedId: s.bedId,
      plantingId: s.plantingId,
      catalogPestId: s.catalogPestId,
      pestId: s.gardenPestId,
      seenOn: s.seenOn,
      severity: s.severity as 'few',
      note: s.note,
    })),
    companionPairs: r.pairs.map((x) => ({
      plant: { varietyKey: x.plantKey, name: x.plantName },
      otherPlant: { varietyKey: x.otherKey, name: x.otherName },
      kind: x.pair.kind,
      reason: x.pair.reason,
    })),
  };
}

/**
 * A property as a backup file, for any member, and a backup restored as a new
 * property owned by whoever restores it. Restoring never changes a property
 * that exists.
 *
 * @see ADR 0056
 */
export class PropertyBackupService {
  constructor(
    private readonly memberships: Pick<GardenMembershipRepository, 'get'>,
    private readonly gardens: Pick<GardenRepository, 'findOwnedByNormalizedName'>,
    private readonly backups: Pick<
      PropertyBackupRepository,
      'read' | 'plantIdsByVarietyKey' | 'write'
    >,
    private readonly newId: () => string = randomUUID,
  ) {}

  /**
   * @returns The file's name, from the property's name and the day, and its content.
   * @throws `NOT_FOUND` for a non-member.
   */
  async backup(
    userId: string,
    gardenId: string,
    now = new Date(),
  ): Promise<{ filename: string; body: PropertyBackupDto }> {
    const read = (await this.memberships.get(gardenId, userId))
      ? await this.backups.read(gardenId)
      : null;
    if (!read) throw domainError('NOT_FOUND', 'Garden not found');
    return {
      filename: exportFilename(read.garden.name, 'backup', now, 'json'),
      body: toBackup(read, now),
    };
  }

  /**
   * Restore a backup as a new property. Its name gets " (restored)" when the
   * member already owns one by that name.
   *
   * @param file - The parsed JSON, not yet checked.
   * @throws `VALIDATION_ERROR` for a file that is not a backup or is damaged.
   */
  async restore(userId: string, file: unknown): Promise<RestoreResultDto> {
    const parsed = propertyBackupSchema.safeParse(file);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const notBackup =
        typeof file !== 'object' ||
        file === null ||
        (file as { format?: unknown }).format !== 'hedgerow-property-backup';
      throw domainError(
        'VALIDATION_ERROR',
        notBackup
          ? 'This file is not a Hedgerow backup'
          : `This backup is damaged: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim(),
      );
    }
    const backup = parsed.data;
    const keys = [
      ...backup.plantings.map((x) => x.plant.varietyKey),
      ...backup.companionPairs.flatMap((x) => [x.plant.varietyKey, x.otherPlant.varietyKey]),
    ];
    const plantIds = await this.backups.plantIdsByVarietyKey([...new Set(keys)]);
    const name = await this.freeName(userId, backup.property.name);
    const { rows, leftOut } = restoreRows(backup, {
      ownerId: userId,
      name,
      plantIds,
      newId: this.newId,
    });
    try {
      await this.backups.write(userId, rows);
    } catch (err) {
      // The file passed its schema but breaks a rule only the database holds
      // (two beds by one name, a bed's sun out of its list): nothing was written.
      if (isIntegrityViolation(err)) {
        throw domainError(
          'VALIDATION_ERROR',
          'This backup is damaged: it breaks a rule of a property, such as two beds by one name',
        );
      }
      throw err;
    }
    return { gardenId: rows.garden.id, name, leftOut };
  }

  /** The backup's name, or the first "(restored)", "(restored 2)", … the member does not own. */
  private async freeName(userId: string, name: string): Promise<string> {
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : n === 2 ? ' (restored)' : ` (restored ${n - 1})`;
      const candidate = `${name.slice(0, 120 - suffix.length)}${suffix}`;
      const taken = await this.gardens.findOwnedByNormalizedName(userId, candidate.toLowerCase());
      if (!taken) return candidate;
    }
  }
}
