// What the gardens library reads and writes, in its own words (ADR 0057). The
// API passes repositories that fit; this library never names one.
import type { GardenRole, PropertyBackupDto } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';

/** A property's settings, place, and size. */
export interface GardenRecord {
  id: string;
  ownerId: string;
  name: string;
  nameNormalized: string;
  notes: string | null;
  hardinessZone: number | null;
  lastFrostMonth: number | null;
  lastFrostDay: number | null;
  firstFrostMonth: number | null;
  firstFrostDay: number | null;
  lateLastFrostMonth: number | null;
  lateLastFrostDay: number | null;
  earlyFirstFrostMonth: number | null;
  earlyFirstFrostDay: number | null;
  /** Twelve monthly mean temperatures in °C, January first. */
  monthlyMeanC: number[] | null;
  lengthInches: number;
  widthInches: number;
  formattedAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  placeId: string | null;
  countryCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A new property: everything but its id and timestamps. */
export type NewGarden = Omit<
  GardenRecord,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'lateLastFrostMonth'
  | 'lateLastFrostDay'
  | 'earlyFirstFrostMonth'
  | 'earlyFirstFrostDay'
  | 'countryCode'
> &
  Partial<
    Pick<
      GardenRecord,
      | 'lateLastFrostMonth'
      | 'lateLastFrostDay'
      | 'earlyFirstFrostMonth'
      | 'earlyFirstFrostDay'
      | 'countryCode'
    >
  >;

/** The fields a change sets; the rest stay as they are. */
export type GardenChanges = Partial<Omit<GardenRecord, 'id' | 'createdAt' | 'updatedAt'>>;

/** Bed and plant counts for the property list, with each sized bed's outline. */
export interface GardenCounts {
  bedCount: number;
  placementCount: number;
  beds: { x: number; y: number; w: number; h: number }[];
}

/** Reads and writes properties. */
export interface GardenStore {
  /**
   * Creates the property and makes `ownerId` its owner, together.
   *
   * @returns `null` when the owner already has a property by that name.
   */
  createOwned(input: NewGarden): Promise<GardenRecord | null>;
  getById(id: string): Promise<GardenRecord | null>;
  /** The member's property by this normalized name, other than `excludeId`. */
  findOwnedByNormalizedName(
    ownerId: string,
    nameNormalized: string,
    excludeId?: string,
  ): Promise<{ id: string } | null>;
  /** One page of the member's properties, by name, each with their role. */
  listForUser(
    userId: string,
    page: number,
    pageSize: number,
  ): Promise<{
    items: Array<GardenRecord & { myRole: GardenRole }>;
    totalCount: number;
    page: number;
    pageSize: number;
  }>;
  countsForGardenIds(ids: string[]): Promise<Map<string, GardenCounts>>;
  /** @returns The changed property; `null` when there is none. */
  update(id: string, changes: GardenChanges): Promise<GardenRecord | null>;
  /** Makes `toUserId` the owner and `fromUserId` a collaborator, together. */
  transferOwner(gardenId: string, fromUserId: string, toUserId: string): Promise<unknown>;
  hardDelete(id: string): Promise<void>;
}

/** A property's members and their roles. */
export interface MemberStore extends MembershipReader {
  listMembers(
    gardenId: string,
  ): Promise<Array<{ userId: string; email: string; displayName: string | null; role: string }>>;
  /** @returns `false` when they already are a member. */
  insert(gardenId: string, userId: string, role: GardenRole): Promise<boolean>;
  updateRole(gardenId: string, userId: string, role: GardenRole): Promise<unknown>;
  delete(gardenId: string, userId: string): Promise<void>;
  /** An account by email, to invite; `null` when there is none. */
  findUserByEmail(
    email: string,
  ): Promise<{ id: string; email: string; displayName: string | null } | null>;
}

/** One photo of a backup archive: its file name there, and its bytes. */
export interface BackupPhoto {
  name: string;
  bytes: Uint8Array;
}

/** A backup without its header (format, version, and when it was made). */
export type BackupContent = Omit<PropertyBackupDto, 'format' | 'version' | 'exportedAt'>;

/**
 * A property as its backup, and a backup written as a new property. The
 * repository maps between the backup and its rows (ADR 0056, ADR 0057).
 */
export interface PropertyArchive {
  /**
   * @returns The property as its backup, naming each photo by its file, and
   *   those photos, read one at a time as they are asked for; `null` when
   *   there is no such property. A photo the store has lost is not among them.
   */
  backupOf(gardenId: string): Promise<{
    content: BackupContent;
    photos: AsyncIterable<BackupPhoto>;
  } | null>;
  /**
   * Writes the backup as a new property owned by `ownerId`, under `name`, with
   * every id new, then each photo as it comes. Plantings and pairs of plants
   * the catalog lacks are left out, and so is a photo the backup names but
   * does not have.
   *
   * @returns The new property's id, and the names of the plants left out.
   * @throws `VALIDATION_ERROR` when the backup links to something it does not
   *   have, breaks a rule only the database holds, or has a photo it does not
   *   name or that is not an image; `CONFLICT` when the owner made a property
   *   by `name` since it was picked. Nothing is kept then.
   */
  restore(input: {
    ownerId: string;
    name: string;
    backup: PropertyBackupDto;
    photos: AsyncIterable<BackupPhoto>;
  }): Promise<{ gardenId: string; leftOut: string[] }>;
}
