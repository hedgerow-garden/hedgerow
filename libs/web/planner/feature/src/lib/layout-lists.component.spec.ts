import { TestBed } from '@angular/core/testing';
import type {
  GardenLayoutDto,
  LayoutWalkwayDto,
  LayoutBedDto,
  SoilTestCreateDto,
  SoilTestOwner,
} from '@hedgerow/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { LayoutAreasList, LayoutBedsList, LayoutWalkwaysList } from './layout-lists';
import { settled } from '@hedgerow/web-shared-ui/testing';

const bed: LayoutBedDto = {
  id: 'b1',
  name: 'North',
  mulch: 'straw',
  geometry: {
    originXInches: 0,
    originYInches: 0,
    lengthInches: 96,
    widthInches: 48,
    orientation: 0,
  },
};
const path: LayoutWalkwayDto = {
  id: 'a1',
  name: 'Path',
  originXInches: 0,
  originYInches: 0,
  lengthInches: 48,
  widthInches: 24,
};

const byLabel = (el: HTMLElement, label: string) =>
  el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

describe('LayoutBedsList', () => {
  it('shows each bed with its mulch and size, and Open and Edit', async () => {
    const fixture = TestBed.createComponent(LayoutBedsList);
    fixture.componentRef.setInput('beds', [bed]);
    fixture.componentRef.setInput('canEdit', true);
    const opened: string[] = [];
    const edited: string[] = [];
    fixture.componentInstance.open.subscribe((id) => opened.push(id));
    fixture.componentInstance.edit.subscribe((id) => edited.push(id));
    fixture.autoDetectChanges();
    await settled(fixture);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('North');
    expect(el.textContent).toContain('Straw');
    expect(el.textContent).toContain('8 × 4 ft');
    byLabel(el, 'Open bed North')!.click();
    byLabel(el, 'Edit bed North')!.click();
    expect(opened).toEqual(['b1']);
    expect(edited).toEqual(['b1']);
  });

  it('a viewer can open a bed but not edit it', async () => {
    const fixture = TestBed.createComponent(LayoutBedsList);
    fixture.componentRef.setInput('beds', [bed]);
    fixture.autoDetectChanges();
    await settled(fixture);
    const el: HTMLElement = fixture.nativeElement;
    expect(byLabel(el, 'Open bed North')).not.toBeNull();
    expect(byLabel(el, 'Edit bed North')).toBeNull();
  });
});

describe('LayoutWalkwaysList', () => {
  it('deletes a walkway only after a confirm', async () => {
    const fixture = TestBed.createComponent(LayoutWalkwaysList);
    fixture.componentRef.setInput('walkways', [path]);
    fixture.componentRef.setInput('canEdit', true);
    const removed: string[] = [];
    fixture.componentInstance.remove.subscribe((a) => removed.push(a.id));
    fixture.autoDetectChanges();
    await settled(fixture);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Path · 4 × 2 ft');
    byLabel(el, 'Delete walkway Path')!.click();
    await settled(fixture);
    byLabel(el, 'Confirm delete Path')!.click();
    expect(removed).toEqual(['a1']);
  });
});

describe('LayoutAreasList', () => {
  const layout = {
    beds: [{ ...bed, areaId: 'veg' }],
    areas: [],
    plantings: [
      { id: 'p1', bedId: 'b1', commonName: 'Carrot' },
      { id: 'p2', bedId: 'b1', commonName: 'Carrot' },
    ],
  } as unknown as GardenLayoutDto;

  async function render() {
    const fixture = TestBed.createComponent(LayoutAreasList);
    const saveTest = vi.fn(async (_owner: SoilTestOwner, _test: SoilTestCreateDto) => true);
    fixture.componentRef.setInput('areas', [
      { id: 'veg', name: 'Kitchen garden', kind: 'vegetable' },
      { id: 'gh', name: 'Greenhouse', kind: 'greenhouse' },
    ]);
    fixture.componentRef.setInput('trays', [{ id: 't1', areaId: 'gh', name: 'Tomato starts' }]);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('canEdit', true);
    fixture.componentRef.setInput('saveTest', saveTest);
    fixture.componentRef.setInput('removeTest', async () => true);
    fixture.autoDetectChanges();
    await settled(fixture);
    return { fixture, el: fixture.nativeElement as HTMLElement, saveTest };
  }

  it('shows each area with its beds, what grows in them, and its trays', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('North: Carrot');
    expect(el.textContent).not.toContain('Carrot, Carrot');
    expect(el.textContent).toContain('1 bed');
    expect(el.textContent).toContain('1 tray');
    expect(el.textContent).toContain('Tomato starts');
  });

  it('passes a rename up with its area', async () => {
    const { fixture, el } = await render();
    const renamed: string[] = [];
    fixture.componentInstance.rename.subscribe(({ area, name }) =>
      renamed.push(`${area.id}:${name}`),
    );
    const input = el.querySelector<HTMLInputElement>('input[name="areaName-veg"]')!;
    input.value = 'Potager';
    input.dispatchEvent(new Event('input'));
    byLabel(el, 'Rename Kitchen garden')!.click();
    expect(renamed).toEqual(['veg:Potager']);
  });

  it('records an area’s soil test against that area, through one stable saver', async () => {
    const { fixture, saveTest } = await render();
    const list = fixture.componentInstance;
    expect(list.saveAreaTest('veg')).toBe(list.saveAreaTest('veg'));
    const test = { testedOn: '2026-04-01' } as SoilTestCreateDto;
    await list.saveAreaTest('veg')(test);
    expect(saveTest).toHaveBeenCalledWith({ areaId: 'veg' }, test);
  });
});
