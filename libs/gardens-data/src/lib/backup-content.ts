import type { PropertyBackupDto } from '@hedgerow/shared-types';
import type { PropertyBackupRepository } from './property-backup-repository';

type Read = NonNullable<Awaited<ReturnType<PropertyBackupRepository['read']>>>;

/** A backup file without its header: what a property's rows become. */
export type BackupContent = Omit<PropertyBackupDto, 'format' | 'version' | 'exportedAt'>;

const monthDay = (month: number | null, day: number | null) =>
  month !== null && day !== null ? { month, day } : null;
const iso = (at: Date | null) => at?.toISOString() ?? null;

/**
 * A property's rows as the content of its backup file: everything but the
 * file's header (format, version, and when it was made).
 *
 * @param photoData - Each journal photo's bytes as base64, by its id; a photo
 *   not in it is left out.
 * @see ADR 0056
 */
export function toBackupContent(r: Read, photoData: ReadonlyMap<string, string>): BackupContent {
  const g = r.garden;
  const photosByEntry = new Map<string, string[]>();
  for (const photo of r.journalPhotos) {
    const data = photoData.get(photo.id);
    if (data === undefined) continue;
    photosByEntry.set(photo.entryId, [...(photosByEntry.get(photo.entryId) ?? []), data]);
  }
  return {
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
    journal: r.journalEntries.map((e) => ({
      bedId: e.bedId,
      plantingId: e.plantingId,
      writtenOn: e.writtenOn,
      note: e.note,
      photos: photosByEntry.get(e.id) ?? [],
    })),
    seedPackets: r.seedPackets.map((x) => ({
      plant: { varietyKey: x.varietyKey, name: x.name },
      packedForYear: x.packet.packedForYear,
      grams: x.packet.grams,
      seeds: x.packet.seeds,
      note: x.packet.note,
    })),
  };
}
