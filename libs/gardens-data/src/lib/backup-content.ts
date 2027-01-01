import { backupPhotoFile, type PropertyBackupDto } from '@hedgerow/shared-types';
import type { PropertyBackupRepository } from './property-backup-repository';

type Read = NonNullable<Awaited<ReturnType<PropertyBackupRepository['read']>>>;

/** A backup without its header: what a property's rows become. */
export type BackupContent = Omit<PropertyBackupDto, 'format' | 'version' | 'exportedAt'>;

/** The photos a backup names, by their row's id, in the order the archive holds them. */
export interface BackupPhotoPlan {
  plantings: Array<{ id: string; name: string }>;
  journal: Array<{ id: string; name: string }>;
}

const monthDay = (month: number | null, day: number | null) =>
  month !== null && day !== null ? { month, day } : null;
const iso = (at: Date | null) => at?.toISOString() ?? null;

/**
 * A property's rows as the content of its backup: everything but the
 * header (format, version, and when it was made), each photo named by its
 * file in the archive.
 *
 * @returns The content, and the photos it names, to be read into the archive.
 * @see ADR 0056
 */
export function toBackupContent(r: Read): { content: BackupContent; photos: BackupPhotoPlan } {
  const g = r.garden;
  const photos: BackupPhotoPlan = { plantings: [], journal: [] };
  const plantingPhoto = new Map<string, string>();
  for (const { planting, photoType } of r.plantings) {
    if (!photoType) continue;
    const name = backupPhotoFile('plantings', photos.plantings.length, photoType);
    photos.plantings.push({ id: planting.id, name });
    plantingPhoto.set(planting.id, name);
  }
  const photosByEntry = new Map<string, string[]>();
  for (const photo of r.journalPhotos) {
    const name = backupPhotoFile('journal', photos.journal.length, photo.contentType);
    photos.journal.push({ id: photo.id, name });
    photosByEntry.set(photo.entryId, [...(photosByEntry.get(photo.entryId) ?? []), name]);
  }
  const content: BackupContent = {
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
      varietyId: x.varietyId,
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
      photo: plantingPhoto.get(x.id) ?? null,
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
    varieties: r.varieties.map((x) => ({
      id: x.variety.id,
      plant: { varietyKey: x.varietyKey, name: x.name },
      name: x.variety.name,
      note: x.variety.note,
      daysToMaturity: x.variety.daysToMaturity,
    })),
    seedPackets: r.seedPackets.map((x) => ({
      plant: { varietyKey: x.varietyKey, name: x.name },
      varietyId: x.packet.varietyId,
      packedForYear: x.packet.packedForYear,
      grams: x.packet.grams,
      seeds: x.packet.seeds,
      note: x.packet.note,
    })),
  };
  return { content, photos };
}
