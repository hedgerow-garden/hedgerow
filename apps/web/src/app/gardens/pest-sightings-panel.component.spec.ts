import { TestBed } from '@angular/core/testing';
import type { PestSightingDto } from '@hedgerow/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { PestSightingsApiService } from '@hedgerow/web-care-data-access';
import { PestSightingsPanel } from './pest-sightings-panel';

const sighting = (over: Partial<PestSightingDto>): PestSightingDto => ({
  id: 's1',
  bedId: 'b1',
  bedName: 'North',
  plantingId: null,
  pest: { source: 'catalog', id: 'aphids', name: 'Aphids' },
  seenOn: '2026-06-01',
  severity: 'few',
  note: null,
  recordedBy: 'Ann',
  ...over,
});

async function render(
  options: { canEdit?: boolean; online?: boolean; pestId?: string | null } = {},
) {
  const list = [
    sighting({ id: 's2', seenOn: '2026-06-08', severity: 'damaging', plantingId: 'p1' }),
    sighting({ note: 'On the new growth' }),
  ];
  const change = vi.fn(async (_g: string, id: string, patch: Partial<PestSightingDto>) => ({
    ...list.find((s) => s.id === id)!,
    ...patch,
  }));
  const remove = vi.fn(async () => undefined);
  TestBed.configureTestingModule({
    providers: [
      {
        provide: PestSightingsApiService,
        useValue: { sightings: async () => list, lookup: async () => [], change, remove },
      },
    ],
  });
  const fixture = TestBed.createComponent(PestSightingsPanel);
  fixture.componentRef.setInput('gardenId', 'g1');
  fixture.componentRef.setInput('bedId', 'b1');
  fixture.componentRef.setInput('plantings', [{ id: 'p1', name: 'Kale', cropId: 'kale' }]);
  fixture.componentRef.setInput('canEdit', options.canEdit ?? true);
  fixture.componentRef.setInput('online', options.online ?? true);
  fixture.componentRef.setInput('pestId', options.pestId ?? null);
  fixture.autoDetectChanges();
  await settled(fixture);
  const el: HTMLElement = fixture.nativeElement;
  const click = async (selector: string) => {
    el.querySelector<HTMLButtonElement>(selector)!.click();
    await settled(fixture);
  };
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  return { fixture, el, click, button, change, remove };
}

/** The radio button whose label reads `text`. */
const radio = (el: HTMLElement, text: string) =>
  [...el.querySelectorAll('label')]
    .find((l) => l.textContent?.trim() === text)!
    .querySelector<HTMLInputElement>('input[type="radio"]')!;

afterEach(() => vi.restoreAllMocks());

describe('PestSightingsPanel', () => {
  it('lists the pests seen, newest first, with how bad, the planting, the note, and who recorded it', async () => {
    const { el } = await render();
    const rows = [...el.querySelectorAll('li')].map((li) => li.textContent ?? '');
    expect(rows[0]).toContain('Doing damage');
    expect(rows[0]).toContain('on Kale');
    expect(rows[1]).toContain('A few');
    expect(rows[1]).toContain('On the new growth');
    expect(rows[1]).toContain('Recorded by Ann');
  });

  it('lets a viewer read but not record, change, or delete', async () => {
    const { el, button } = await render({ canEdit: false });
    expect(el.textContent).toContain('Aphids');
    expect(button('Record a pest')).toBeUndefined();
    expect(button('Change')).toBeUndefined();
    expect(button('Delete')).toBeUndefined();
  });

  it('says recording needs a connection when offline', async () => {
    const { el, button } = await render({ online: false });
    expect(el.textContent).toContain('Recording a pest needs a connection');
    expect(button('Record a pest')).toBeUndefined();
  });

  it("opens the form at once for a Scout task's pest", async () => {
    const { el } = await render({ pestId: 'aphids' });
    expect(el.querySelector('og-pest-sighting-form')).not.toBeNull();
  });

  it('changes how bad a sighting was', async () => {
    const { el, click, change } = await render();
    await click('[aria-label^="Change Aphids"]');
    radio(el, 'Spreading').click();
    await click('form button[type="submit"]');
    expect(change).toHaveBeenCalledWith(
      'g1',
      's2',
      expect.objectContaining({ severity: 'spreading', seenOn: '2026-06-08' }),
    );
    expect(el.textContent).toContain('Spreading');
  });

  it('deletes a sighting once confirmed', async () => {
    const { fixture, el, click, button, remove } = await render();
    await click('[aria-label^="Delete Aphids"]');
    button('Confirm delete')!.click();
    await settled(fixture);
    expect(remove).toHaveBeenCalledWith('g1', 's2');
    expect(el.querySelectorAll('li')).toHaveLength(1);
  });
});
