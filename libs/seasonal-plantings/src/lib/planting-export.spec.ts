import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlantingExportService } from './planting-export';

const tomato = {
  id: 'p1',
  seasonYear: 2025,
  life: 'annual',
  startMethod: 'transplant',
  plannedOn: '2025-05-01',
  indoorStartedOn: '2025-03-20',
  plantedOn: '2025-05-10',
  harvestedOn: null,
  plantedYear: null,
  rootstock: null,
  yearsToFruit: null,
  note: 'Staked, "Florida weave"\nby the fence',
  commonName: 'Tomato',
  cultivar: 'Brandywine',
  species: 'Solanum lycopersicum',
  areaName: 'Vegetables',
  bedName: 'Bed 1',
  trayName: null,
};
const apple = {
  ...tomato,
  id: 'p2',
  seasonYear: 2026,
  life: 'tree',
  startMethod: 'direct_seed',
  indoorStartedOn: null,
  plantedYear: 2024,
  rootstock: 'M26',
  yearsToFruit: 3,
  note: '=HYPERLINK("http://example.com")',
  commonName: 'Apple',
  cultivar: 'Cox',
  species: 'Malus domestica',
  areaName: 'Orchard',
  bedName: 'Apple 1',
};

function exporter(member = true, name = 'Back Garden & Allotment') {
  return new PlantingExportService(
    { get: async () => (member ? ({ role: 'viewer' } as never) : null) },
    {
      listForExport: async () => [tomato, apple],
      listHarvests: async () => [
        { plantingId: 'p1', harvestedOn: '2025-08-01', grams: 1234, count: 6 },
        { plantingId: 'p1', harvestedOn: '2025-08-03', grams: null, count: 2 },
        { plantingId: 'gone', harvestedOn: '2025-08-04', grams: 10, count: null },
      ],
    },
    { getById: async () => ({ name }) as never },
  );
}

function lines(body: string) {
  expect(body.startsWith('﻿')).toBe(true);
  expect(body.endsWith('\r\n')).toBe(true);
  return body.slice(1, -2).split('\r\n');
}

describe('PlantingExportService', () => {
  afterEach(() => vi.useRealTimers());

  it('lists every planting with the editor’s labels, quoting commas, quotes, and line breaks', async () => {
    const { body } = await exporter().csv('u', 'g', 'plantings', 'metric');
    const [header, first] = body.slice(1).split('\r\n');
    expect(header).toBe(
      'Plant,Variety,Scientific name,Life,Season,Area,Bed,Tray,Start,Planned for,Sown indoors,' +
        'Planted,Harvest,Planted year,Rootstock,Years to fruit,Note,Planting ID',
    );
    expect(first).toBe(
      'Tomato,Brandywine,Solanum lycopersicum,Annual,2025,Vegetables,Bed 1,,Transplant,' +
        '2025-05-01,2025-03-20,2025-05-10,,,,,"Staked, ""Florida weave""\nby the fence",p1',
    );
  });

  it('keeps a note that looks like a formula as text', async () => {
    const { body } = await exporter().csv('u', 'g', 'plantings', 'metric');
    expect(body).toContain(
      'Apple,Cox,Malus domestica,Tree,2026,Orchard,Apple 1,,Direct seed,2025-05-01,,2025-05-10,,' +
        `2024,M26,3,"'=HYPERLINK(""http://example.com"")",p2`,
    );
  });

  it('lists harvests in the member’s units and leaves out one whose planting is not listed', async () => {
    const metric = lines((await exporter().csv('u', 'g', 'harvests', 'metric')).body);
    expect(metric).toEqual([
      'Date,Plant,Variety,Season,Bed,Weight (kg),Picked,Planting ID',
      '2025-08-01,Tomato,Brandywine,2025,Bed 1,1.234,6,p1',
      '2025-08-03,Tomato,Brandywine,2025,Bed 1,,2,p1',
    ]);
    const imperial = lines((await exporter().csv('u', 'g', 'harvests', 'imperial')).body);
    expect(imperial[0]).toContain('Weight (lb)');
    expect(imperial[1]).toBe('2025-08-01,Tomato,Brandywine,2025,Bed 1,2.72,6,p1');
  });

  it('names the file for the property, the file, and the day', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T12:00:00Z') });
    expect((await exporter().csv('u', 'g', 'harvests', 'metric')).filename).toBe(
      'back-garden-allotment-harvests-2026-12-15.csv',
    );
    expect((await exporter(true, 'Ünë').csv('u', 'g', 'plantings', 'metric')).filename).toBe(
      'une-plantings-2026-12-15.csv',
    );
    expect((await exporter(true, '庭').csv('u', 'g', 'plantings', 'metric')).filename).toBe(
      'property-plantings-2026-12-15.csv',
    );
  });

  it('refuses someone who is not a member', async () => {
    await expect(exporter(false).csv('u', 'g', 'plantings', 'metric')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
