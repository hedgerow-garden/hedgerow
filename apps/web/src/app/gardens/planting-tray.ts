import { Component, input, output } from '@angular/core';
import { plantName } from '@hedgerow/shared-types';
import type { LayoutPlantingDto } from '@hedgerow/shared-types';

@Component({
  standalone: true,
  selector: 'og-planting-tray',
  template: `
    <section class="unplaced-tray" [attr.aria-label]="title()">
      <h3>{{ title() }}</h3>
      @if (!plantings().length) {
        <p class="muted">{{ emptyText() }}</p>
      } @else {
        @if (canEdit()) {
          <p class="muted">Drag a plant onto the bed.</p>
        }
        <ul class="card-list">
          @for (p of plantings(); track p.id) {
            <li>
              <button
                type="button"
                class="tray-item"
                [attr.data-planting-id]="p.id"
                [attr.aria-label]="label(p)"
                (pointerdown)="onPointerDown($event, p)"
              >
                {{ label(p) }}
              </button>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class PlantingTray {
  readonly plantings = input<LayoutPlantingDto[]>([]);
  readonly title = input('Waiting transplants');
  readonly emptyText = input('No transplants waiting.');
  readonly canEdit = input(false);
  readonly online = input(true);
  readonly startDrag = output<{ plantingId: string; pointerId: number }>();
  readonly offlineRequired = output();

  label(p: LayoutPlantingDto) {
    return p.status === 'active' ? plantName(p) : `${plantName(p)} (removed from catalog)`;
  }

  onPointerDown(ev: PointerEvent, planting: LayoutPlantingDto) {
    if (!this.canEdit()) return;
    if (!this.online()) {
      this.offlineRequired.emit();
      return;
    }
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    this.startDrag.emit({ plantingId: planting.id, pointerId: ev.pointerId });
  }
}
