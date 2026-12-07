import { arrayOverlaps, eq, inArray } from 'drizzle-orm';
import type { CatalogPestDto, PestKind, ScoutStage } from '@hedgerow/shared-types';
import type { AppDatabase } from './db';
import { catalogPests } from './schema';

type Row = typeof catalogPests.$inferSelect;

/** The shared catalog's pests, replaced whole by each dataset release. */
export class CatalogPestRepository {
  constructor(private readonly db: AppDatabase) {}

  /** Swap in a release's pests. Call inside the import's transaction. */
  async replaceAll(pests: CatalogPestDto[]) {
    await this.db.delete(catalogPests);
    if (pests.length === 0) return;
    await this.db.insert(catalogPests).values(
      pests.map((pest) => ({
        id: pest.id,
        name: pest.name,
        aliases: pest.aliases,
        scientificName: pest.scientificName,
        kind: pest.kind,
        crops: pest.crops,
        signs: pest.signs,
        scoutStages: pest.scoutStages,
        controls: pest.controls,
        occursIn: pest.occursIn,
        regions: pest.regions,
      })),
    );
  }

  /** The ids and names of these pests that the catalog holds, A to Z. */
  async namesFor(ids: string[]): Promise<Array<{ id: string; name: string }>> {
    if (ids.length === 0) return [];
    return this.db
      .select({ id: catalogPests.id, name: catalogPests.name })
      .from(catalogPests)
      .where(inArray(catalogPests.id, ids))
      .orderBy(catalogPests.name);
  }

  /**
   * One pest by its catalog id.
   *
   * @returns `null` when the catalog lacks it.
   */
  async get(id: string): Promise<CatalogPestDto | null> {
    const [row] = await this.db.select().from(catalogPests).where(eq(catalogPests.id, id)).limit(1);
    return row ? toDto(row) : null;
  }

  /** Pests that attack any of these crops, A to Z. */
  async listForCrops(cropIds: string[]): Promise<CatalogPestDto[]> {
    if (cropIds.length === 0) return [];
    const rows = await this.db
      .select()
      .from(catalogPests)
      .where(arrayOverlaps(catalogPests.crops, cropIds))
      .orderBy(catalogPests.name);
    return rows.map(toDto);
  }
}

function toDto(row: Row): CatalogPestDto {
  return {
    id: row.id,
    name: row.name,
    aliases: row.aliases,
    scientificName: row.scientificName,
    kind: row.kind as PestKind,
    crops: row.crops,
    signs: row.signs,
    scoutStages: row.scoutStages as ScoutStage[],
    controls: row.controls,
    occursIn: row.occursIn,
    regions: row.regions,
  };
}
