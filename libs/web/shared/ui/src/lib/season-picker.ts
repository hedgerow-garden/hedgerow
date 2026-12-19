import { Component, input, output } from '@angular/core';

/**
 * Which season a plan or planting list shows (ADR 0040): this one, or the
 * next, planned while this one grows.
 */
@Component({
  selector: 'og-season-picker',
  standalone: true,
  template: `
    <label class="season-picker">
      Season
      <select
        name="season"
        [value]="asText(shown())"
        (change)="picked.emit(asNumber($any($event.target).value))"
      >
        <option [value]="asText(current())" [selected]="shown() === current()">
          {{ current() }} (now)
        </option>
        <option [value]="asText(current() + 1)" [selected]="shown() === current() + 1">
          {{ current() + 1 }} (planning)
        </option>
      </select>
    </label>
  `,
})
export class SeasonPicker {
  readonly asText = String;
  readonly asNumber = Number;
  /** The property's current season. */
  current = input.required<number>();
  /** The season shown. */
  shown = input.required<number>();
  picked = output<number>();
}
