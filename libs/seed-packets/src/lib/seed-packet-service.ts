import type { MembershipReader } from '@hedgerow/auth';
import { checkedVariety, type FindVariety } from '@hedgerow/garden-varieties';
import {
  domainError,
  gardenAccess,
  type GardenRole,
  type SeedPacketDto,
  type SeedPacketsDto,
} from '@hedgerow/shared-types';
import { seedViability } from './viability';

/** Errors this service throws, each safe to show a household. */
export const SEED_PACKET_ERRORS = {
  viewer: () => domainError('FORBIDDEN', 'Viewers cannot change seed packets'),
  plantNotFound: () => domainError('NOT_FOUND', 'Plant not found'),
  packetNotFound: () => domainError('NOT_FOUND', 'Seed packet not found'),
} as const;

/** A stored packet, with its plant's name and how long its seed keeps. */
export interface SeedPacketRow {
  id: string;
  plantId: string;
  /** The property's own variety of the plant; `null` for the plant as the catalog has it. */
  varietyId: string | null;
  commonName: string;
  /** The variety's name when it has one, else the catalog plant's cultivar. */
  cultivar: string | null;
  packedForYear: number | null;
  grams: number | null;
  seeds: number | null;
  note: string | null;
  /** Years the plant's seed keeps, from the catalog; `null` when it does not say. */
  viabilityYears: number | null;
}

/** What a packet's variety, year, amount, and note are set to. */
export interface SeedPacketFields {
  varietyId: string | null;
  packedForYear: number | null;
  grams: number | null;
  seeds: number | null;
  note: string | null;
}

/** Where a property's packets are kept; the repository implements it. */
export interface SeedPacketStore {
  /** The property's packets, A to Z by plant. */
  list(gardenId: string): Promise<SeedPacketRow[]>;
  /** @returns `null` when the property has no such packet. */
  get(gardenId: string, id: string): Promise<SeedPacketRow | null>;
  insert(input: SeedPacketFields & { gardenId: string; plantId: string }): Promise<string>;
  update(gardenId: string, id: string, patch: Partial<SeedPacketFields>): Promise<void>;
  delete(gardenId: string, id: string): Promise<void>;
  /** Whether the catalog has the plant. */
  plantExists(plantId: string): Promise<boolean>;
}

/**
 * The plants of these that can be started from seed at the property in the
 * week from `asOf`, sown where they grow, indoors, or for fall.
 *
 * @param asOf - The member's today, `YYYY-MM-DD`.
 */
export type SowableThisWeek = (
  gardenId: string,
  userId: string,
  asOf: string,
  plantIds: string[],
) => Promise<Set<string>>;

/**
 * A property's seed packets. Members read; owners and collaborators write.
 * Nothing sown takes seed off a packet: members change amounts by hand.
 *
 * @see ADR 0065
 */
export class SeedPacketService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly store: SeedPacketStore,
    private readonly sowable: SowableThisWeek,
    /** The property's own varieties, so a packet names only one of its plant. */
    private readonly findVariety: FindVariety,
  ) {}

  /**
   * The property's packets, A to Z, each with whether its seed is still good
   * and whether it can be sown this week.
   *
   * @param asOf - The member's today, `YYYY-MM-DD`; its year is the season
   *   viability is judged for.
   * @throws `NOT_FOUND` for a non-member.
   */
  async list(gardenId: string, userId: string, asOf: string): Promise<SeedPacketsDto> {
    const membership = gardenAccess(
      await this.memberships.get(gardenId, userId),
      'view',
      SEED_PACKET_ERRORS.viewer,
    );
    const rows = await this.store.list(gardenId);
    const plantIds = [...new Set(rows.map((row) => row.plantId))];
    const sowable = plantIds.length
      ? await this.sowable(gardenId, userId, asOf, plantIds)
      : new Set<string>();
    return {
      myRole: membership.role as GardenRole,
      packets: rows.map((row) => toPacket(row, seasonOf(asOf), sowable.has(row.plantId))),
    };
  }

  /**
   * Adds a packet of a catalog plant's seed.
   *
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member, a plant
   *   the catalog lacks, or a variety the property lacks; `VALIDATION_ERROR`
   *   for a variety of another plant.
   */
  async add(
    gardenId: string,
    userId: string,
    input: { plantId: string } & Partial<SeedPacketFields>,
    asOf: string,
  ): Promise<SeedPacketDto> {
    await this.requireEditor(gardenId, userId);
    if (!(await this.store.plantExists(input.plantId))) throw SEED_PACKET_ERRORS.plantNotFound();
    const varietyId = await checkedVariety(
      this.findVariety,
      { gardenId, ...input },
      input.varietyId,
    );
    const id = await this.store.insert({
      gardenId,
      plantId: input.plantId,
      varietyId: varietyId ?? null,
      packedForYear: input.packedForYear ?? null,
      grams: input.grams ?? null,
      seeds: input.seeds ?? null,
      note: input.note?.trim() || null,
    });
    return this.packet(gardenId, userId, id, asOf);
  }

  /**
   * Changes a packet's variety, year, amount, or note.
   *
   * @param edit - The packet, and its fields to change: only those given change;
   *   `null`, or a blank note, clears one.
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member, an unknown
   *   packet, or a variety the property lacks; `VALIDATION_ERROR` for a variety
   *   of another plant.
   */
  async change(
    gardenId: string,
    userId: string,
    edit: { id: string; patch: Partial<SeedPacketFields> },
    asOf: string,
  ): Promise<SeedPacketDto> {
    const { id, patch } = edit;
    await this.requireEditor(gardenId, userId);
    const current = await this.store.get(gardenId, id);
    if (!current) throw SEED_PACKET_ERRORS.packetNotFound();
    const varietyId = await checkedVariety(
      this.findVariety,
      { gardenId, plantId: current.plantId },
      patch.varietyId,
    );
    await this.store.update(gardenId, id, {
      ...patch,
      varietyId,
      ...(patch.note !== undefined ? { note: patch.note?.trim() || null } : {}),
    });
    return this.packet(gardenId, userId, id, asOf);
  }

  /** @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member or an unknown packet. */
  async remove(gardenId: string, userId: string, id: string): Promise<void> {
    await this.requireEditor(gardenId, userId);
    if (!(await this.store.get(gardenId, id))) throw SEED_PACKET_ERRORS.packetNotFound();
    await this.store.delete(gardenId, id);
  }

  /** One packet as the list gives it, read back after a write. */
  private async packet(
    gardenId: string,
    userId: string,
    id: string,
    asOf: string,
  ): Promise<SeedPacketDto> {
    const row = await this.store.get(gardenId, id);
    // Gone only if another member deleted it between the write and this read.
    if (!row) throw SEED_PACKET_ERRORS.packetNotFound();
    const sowable = await this.sowable(gardenId, userId, asOf, [row.plantId]);
    return toPacket(row, seasonOf(asOf), sowable.has(row.plantId));
  }

  private async requireEditor(gardenId: string, userId: string) {
    gardenAccess(await this.memberships.get(gardenId, userId), 'edit', SEED_PACKET_ERRORS.viewer);
  }
}

/** The season a `YYYY-MM-DD` day falls in: its calendar year. */
function seasonOf(asOf: string): number {
  return Number(asOf.slice(0, 4));
}

function toPacket(row: SeedPacketRow, seasonYear: number, sowThisWeek: boolean): SeedPacketDto {
  return {
    id: row.id,
    plantId: row.plantId,
    varietyId: row.varietyId,
    commonName: row.commonName,
    cultivar: row.cultivar,
    packedForYear: row.packedForYear,
    grams: row.grams,
    seeds: row.seeds,
    note: row.note,
    viability: seedViability(row.packedForYear, row.viabilityYears, seasonYear),
    sowThisWeek,
  };
}
