import {
  domainError,
  JOURNAL_PHOTO_MAX_BYTES,
  photoType,
  type PropertyBackupDto,
} from '@hedgerow/shared-types';
import type { PropertyRestoreRows } from './property-backup-repository';

/** What a restore is given besides the file. */
export interface RestoreTarget {
  ownerId: string;
  name: string;
  /** This install's plant ids by variety key. */
  plantIds: Map<string, string>;
  newId: () => string;
}

function damaged(what: string): Error {
  return domainError('VALIDATION_ERROR', `This backup is damaged: ${what}`);
}

/** Fresh ids for one kind of row, and the way to follow a link to one. */
function idMap(ids: string[], what: string, newId: () => string) {
  const map = new Map<string, string>();
  for (const id of ids) {
    if (map.has(id)) throw damaged(`two ${what}s share an id`);
    map.set(id, newId());
  }
  const get = (id: string, from: string): string => {
    const found = map.get(id);
    if (!found) throw damaged(`${from} names a ${what} it does not have`);
    return found;
  };
  return {
    get,
    maybe: (id: string | null, from: string): string | null => (id === null ? null : get(id, from)),
  };
}

const lower = (name: string) => name.trim().toLowerCase();

/**
 * The journal's rows and photo bytes. Entries get increasing creation times
 * so notes of one day keep their order; a note about a planting left out
 * stays, about no planting.
 */
function journalRows(
  journal: NonNullable<PropertyBackupDto['journal']>,
  links: {
    gardenId: string;
    newId: () => string;
    bed: (id: string | null, from: string) => string | null;
    planting: (id: string, from: string) => string | null;
  },
): Pick<PropertyRestoreRows, 'journalEntries' | 'journalPhotos' | 'photoFiles'> {
  const { gardenId, newId } = links;
  const rows: Pick<PropertyRestoreRows, 'journalEntries' | 'journalPhotos' | 'photoFiles'> = {
    journalEntries: [],
    journalPhotos: [],
    photoFiles: [],
  };
  const start = Date.now() - journal.length;
  journal.forEach((entry, i) => {
    const entryId = newId();
    rows.journalEntries.push({
      id: entryId,
      gardenId,
      bedId: links.bed(entry.bedId, 'a journal entry'),
      plantingId:
        entry.plantingId === null ? null : links.planting(entry.plantingId, 'a journal entry'),
      writtenOn: entry.writtenOn,
      note: entry.note,
      authorId: null,
      createdAt: new Date(start + i),
    });
    for (const data of entry.photos) {
      const bytes = Buffer.from(data, 'base64');
      const contentType = photoType(bytes);
      if (!contentType || bytes.byteLength > JOURNAL_PHOTO_MAX_BYTES) {
        throw damaged('a journal photo is not a JPEG, PNG, or WebP image of at most 5 MB');
      }
      const photoId = newId();
      rows.journalPhotos.push({
        id: photoId,
        entryId,
        gardenId,
        contentType,
        byteSize: bytes.byteLength,
      });
      rows.photoFiles.push({ photoId, bytes, contentType });
    }
  });
  return rows;
}
const date = (iso: string | null) => (iso ? new Date(iso) : undefined);

/**
 * The rows that make a backup a new property: every id new, every link inside
 * the file followed, and plantings, pairs, and seed packets of plants this
 * install's catalog lacks left out with what hangs on them.
 *
 * @returns The rows, and the names of the plants left out, each once.
 * @throws `VALIDATION_ERROR` when the file links to something it does not have.
 * @see ADR 0056
 */
export function restoreRows(
  backup: PropertyBackupDto,
  target: RestoreTarget,
): { rows: PropertyRestoreRows; leftOut: string[] } {
  const { newId } = target;
  const gardenId = newId();
  const p = backup.property;
  const areas = idMap(
    backup.areas.map((a) => a.id),
    'area',
    newId,
  );
  const trays = idMap(
    backup.trays.map((t) => t.id),
    'tray',
    newId,
  );
  const beds = idMap(
    backup.beds.map((b) => b.id),
    'bed',
    newId,
  );
  const pests = idMap(
    backup.pests.map((x) => x.id),
    'pest',
    newId,
  );
  const plantings = idMap(
    backup.plantings.map((x) => x.id),
    'planting',
    newId,
  );

  const leftOut = new Set<string>();
  const plantOf = (plant: { varietyKey: string; name: string }) => {
    const id = target.plantIds.get(plant.varietyKey);
    if (!id) leftOut.add(plant.name);
    return id;
  };
  /** Plantings kept, by their id in the file. */
  const kept = new Set<string>();
  const plantingRows: PropertyRestoreRows['plantings'] = [];
  for (const x of backup.plantings) {
    const plantId = plantOf(x.plant);
    if (!plantId) continue;
    kept.add(x.id);
    plantingRows.push({
      id: plantings.get(x.id, 'a planting'),
      gardenId,
      plantId,
      bedId: beds.maybe(x.bedId, 'a planting'),
      trayId: trays.maybe(x.trayId, 'a planting'),
      plannedOn: x.plannedOn,
      plantedOn: x.plantedOn,
      harvestedOn: x.harvestedOn,
      layoutXInches: x.layoutXInches,
      layoutYInches: x.layoutYInches,
      startMethod: x.startMethod,
      indoorStartedOn: x.indoorStartedOn,
      seasonYear: x.seasonYear,
      life: x.life,
      note: x.note,
      photo: x.photo,
      plantedYear: x.plantedYear,
      rootstock: x.rootstock,
      yearsToFruit: x.yearsToFruit,
      spacingFeet: x.spacingFeet,
      createdAt: date(x.createdAt),
    });
  }
  /** A planting's new id; `null` for one left out with its plant. */
  const keptPlanting = (id: string, from: string): string | null => {
    const newPlantingId = plantings.get(id, from);
    return kept.has(id) ? newPlantingId : null;
  };

  const rows: PropertyRestoreRows = {
    garden: {
      id: gardenId,
      ownerId: target.ownerId,
      name: target.name,
      nameNormalized: lower(target.name),
      notes: p.notes,
      hardinessZone: p.hardinessZone,
      lastFrostMonth: p.lastFrost?.month ?? null,
      lastFrostDay: p.lastFrost?.day ?? null,
      firstFrostMonth: p.firstFrost?.month ?? null,
      firstFrostDay: p.firstFrost?.day ?? null,
      lateLastFrostMonth: p.lateLastFrost?.month ?? null,
      lateLastFrostDay: p.lateLastFrost?.day ?? null,
      earlyFirstFrostMonth: p.earlyFirstFrost?.month ?? null,
      earlyFirstFrostDay: p.earlyFirstFrost?.day ?? null,
      monthlyMeanC: p.monthlyMeanC,
      lengthInches: p.lengthInches,
      widthInches: p.widthInches,
      formattedAddress: p.place?.formattedAddress ?? null,
      latitude: p.place?.latitude ?? null,
      longitude: p.place?.longitude ?? null,
      placeId: p.place?.placeId ?? null,
      countryCode: p.place?.countryCode ?? null,
    },
    seasons: backup.seasons.map((s) => ({
      gardenId,
      year: s.year,
      status: s.status,
      closedAt: date(s.closedAt) ?? null,
    })),
    areas: backup.areas.map((a) => ({
      id: areas.get(a.id, 'an area'),
      gardenId,
      name: a.name,
      nameNormalized: lower(a.name),
      kind: a.kind,
    })),
    trays: backup.trays.map((t) => ({
      id: trays.get(t.id, 'a tray'),
      gardenId,
      areaId: areas.get(t.areaId, 'a tray'),
      name: t.name,
      nameNormalized: lower(t.name),
    })),
    beds: backup.beds.map((b) => ({
      ...b,
      id: beds.get(b.id, 'a bed'),
      gardenId,
      areaId: areas.get(b.areaId, 'a bed'),
      nameNormalized: lower(b.name),
    })),
    shapes: backup.shapes.map((s) => ({ ...s, gardenId, nameNormalized: lower(s.name) })),
    plantings: plantingRows,
    harvests: backup.harvests.flatMap((h) => {
      const plantingId = keptPlanting(h.plantingId, 'a harvest');
      return plantingId ? [{ ...h, plantingId }] : [];
    }),
    careEvents: backup.careEvents.flatMap((e) => {
      const plantingId = keptPlanting(e.plantingId, 'a care event');
      return plantingId ? [{ ...e, plantingId }] : [];
    }),
    scoutEvents: backup.scoutEvents.map((e) => ({ ...e, bedId: beds.get(e.bedId, 'a scout') })),
    ignoredPests: backup.ignoredPests.map((pestId) => ({ gardenId, pestId })),
    soilTests: backup.soilTests.map((s) => {
      if ((s.areaId === null) === (s.bedId === null)) {
        throw damaged('a soil test belongs to neither or both of an area and a bed');
      }
      return {
        ...s,
        areaId: areas.maybe(s.areaId, 'a soil test'),
        bedId: beds.maybe(s.bedId, 'a soil test'),
      };
    }),
    pests: backup.pests.map((x) => ({
      id: pests.get(x.id, 'a pest'),
      gardenId,
      name: x.name,
      crops: x.crops,
    })),
    pestSightings: backup.pestSightings.map((s) => {
      if ((s.catalogPestId === null) === (s.pestId === null)) {
        throw damaged('a pest sighting names neither or both of a catalog pest and its own');
      }
      return {
        gardenId,
        bedId: beds.get(s.bedId, 'a pest sighting'),
        // A sighting stays when its planting is left out, as when one is deleted.
        plantingId: s.plantingId === null ? null : keptPlanting(s.plantingId, 'a pest sighting'),
        catalogPestId: s.catalogPestId,
        gardenPestId: pests.maybe(s.pestId, 'a pest sighting'),
        seenOn: s.seenOn,
        severity: s.severity,
        note: s.note,
      };
    }),
    companionPairs: backup.companionPairs.flatMap((pair) => {
      const plantId = plantOf(pair.plant);
      const otherPlantId = plantOf(pair.otherPlant);
      return plantId && otherPlantId
        ? [{ gardenId, plantId, otherPlantId, kind: pair.kind, reason: pair.reason }]
        : [];
    }),
    ...journalRows(backup.journal ?? [], {
      gardenId,
      newId,
      bed: beds.maybe,
      planting: keptPlanting,
    }),
    seedPackets: (backup.seedPackets ?? []).flatMap((packet) => {
      const plantId = plantOf(packet.plant);
      if (!plantId) return [];
      const { plant: _plant, ...fields } = packet;
      return [{ gardenId, plantId, ...fields }];
    }),
  };
  return { rows, leftOut: [...leftOut].sort((a, b) => a.localeCompare(b)) };
}
