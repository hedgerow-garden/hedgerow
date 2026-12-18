import { Component, OnInit, inject, signal } from '@angular/core';
import { plantName } from '@hedgerow/shared-types';
import { RouterLink } from '@angular/router';
import type { FavoriteListItemDto } from '@hedgerow/shared-types';
import { FavoritesApiService } from '@hedgerow/web-catalog-data-access';

@Component({
  standalone: true,
  imports: [RouterLink],
  template: `
    <h2>Favorites</h2>
    @if (loading()) {
      <p class="muted">Loading…</p>
    } @else if (items().length === 0) {
      <p class="muted">No favorites yet.</p>
    } @else {
      <div class="card-list">
        @for (f of items(); track f.favoriteId) {
          <div class="row">
            <a [routerLink]="['/plants', f.plant.id]">
              {{ plantName(f.plant) }}
              @if (f.unavailable) {
                <span class="badge">Unavailable</span>
              }
            </a>
            <button type="button" class="btn btn-secondary" (click)="remove(f.plant.id)">
              Remove
            </button>
          </div>
        }
      </div>
    }
  `,
})
export class FavoritesListPage implements OnInit {
  readonly plantName = plantName;
  private readonly api = inject(FavoritesApiService);
  items = signal<FavoriteListItemDto[]>([]);
  loading = signal(true);

  ngOnInit() {
    void this.load();
  }

  async load() {
    this.loading.set(true);
    try {
      this.items.set((await this.api.list()).items);
    } finally {
      this.loading.set(false);
    }
  }

  async remove(plantId: string) {
    await this.api.remove(plantId);
    await this.load();
  }
}
