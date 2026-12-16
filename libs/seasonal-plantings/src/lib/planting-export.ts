import { exportFilename, type Units } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { weightUnit, weightValue } from '@hedgerow/units';
import { PLANTING_ERRORS } from './domain-error';
import type {
  HarvestRow,
  PlantingExportReader,
  PlantingExportRow,
  PlantingGardenReader,
} from './ports';

type Cell = string | number | null;

/**
 * A cell a spreadsheet will not run: text starting with `=`, `+`, `-`, `@`,
 * a tab, or a carriage return gets a leading apostrophe, so a note such as
 * `=HYPERLINK(…)` stays text (OWASP "CSV injection"). Numbers are left alone.
 */
function cell(value: Cell): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * A CSV file (RFC 4180, CRLF line ends) with a byte order mark, so a
 * spreadsheet opens accented variety names as UTF-8.
 */
function toCsv(header: string[], rows: Cell[][]): string {
  return '﻿' + [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

const START = { direct_seed: 'Direct seed', transplant: 'Transplant' } as Record<string, string>;
const LIFE = { annual: 'Annual', perennial: 'Perennial', tree: 'Tree' } as Record<string, string>;

/**
 * Every planting a property had, one per line, with the planting editor's
 * labels. Photos are left out.
 *
 * @see {@link harvestsCsv} for what each planting yielded.
 */
function plantingsCsv(rows: PlantingExportRow[]): string {
  return toCsv(
    [
      'Plant',
      'Variety',
      'Scientific name',
      'Life',
      'Season',
      'Area',
      'Bed',
      'Tray',
      'Start',
      'Planned for',
      'Sown indoors',
      'Planted',
      'Harvest',
      'Planted year',
      'Rootstock',
      'Years to fruit',
      'Note',
      'Planting ID',
    ],
    rows.map((p) => [
      p.commonName,
      p.cultivar,
      p.species,
      LIFE[p.life] ?? p.life,
      p.seasonYear,
      p.areaName,
      p.bedName,
      p.trayName,
      START[p.startMethod] ?? p.startMethod,
      p.plannedOn,
      p.indoorStartedOn,
      p.plantedOn,
      p.harvestedOn,
      p.plantedYear,
      p.rootstock,
      p.yearsToFruit,
      p.note,
      p.id,
    ]),
  );
}

/**
 * Every harvest at a property, oldest first, with its planting's names.
 * Weights are in the member's units; a harvest of a planting not in
 * `plantings` is left out.
 */
function harvestsCsv(plantings: PlantingExportRow[], harvests: HarvestRow[], units: Units): string {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const rows: Cell[][] = [];
  for (const h of harvests) {
    const p = byId.get(h.plantingId);
    if (!p) continue;
    rows.push([
      h.harvestedOn,
      p.commonName,
      p.cultivar,
      p.seasonYear,
      p.bedName,
      h.grams === null ? null : weightValue(h.grams, units),
      h.count,
      p.id,
    ]);
  }
  return toCsv(
    [
      'Date',
      'Plant',
      'Variety',
      'Season',
      'Bed',
      `Weight (${weightUnit(units)})`,
      'Picked',
      'Planting ID',
    ],
    rows,
  );
}

/** What a property's plantings or harvests export as. */
export type PlantingExportFile = 'plantings' | 'harvests';

/**
 * A property's plantings or harvests as a CSV download, for any member: a
 * viewer can already read all of it in the app (#301).
 */
export class PlantingExportService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly plantings: PlantingExportReader,
    private readonly gardens: PlantingGardenReader,
  ) {}

  /**
   * @param units - The member's, for harvest weights.
   * @returns The file's name, from the property's name and today's date, and its text.
   * @throws `NOT_FOUND` for a non-member.
   */
  async csv(
    userId: string,
    gardenId: string,
    file: PlantingExportFile,
    units: Units,
  ): Promise<{ filename: string; body: string }> {
    if (!(await this.memberships.get(gardenId, userId))) throw PLANTING_ERRORS.gardenNotFound();
    const [garden, plantings] = await Promise.all([
      this.gardens.getById(gardenId),
      this.plantings.listForExport(gardenId),
    ]);
    const body =
      file === 'plantings'
        ? plantingsCsv(plantings)
        : harvestsCsv(plantings, await this.plantings.listHarvests(gardenId), units);
    return { filename: exportFilename(garden?.name ?? '', file, new Date(), 'csv'), body };
  }
}
