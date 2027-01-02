import {
  domainError,
  gardenAccess,
  JOURNAL_PAGE_ENTRIES,
  JOURNAL_PHOTO_MAX_BYTES,
  JOURNAL_PHOTOS_PER_ENTRY,
  photoType,
} from '@hedgerow/shared-types';
import type {
  JournalDto,
  JournalEntryCreate,
  JournalEntryDto,
  JournalEntryPatch,
  PestSightingDto,
} from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';

/** Errors this service throws, each safe to show a household. */
export const JOURNAL_ERRORS = {
  viewer: () => domainError('FORBIDDEN', 'Viewers cannot write in the journal'),
  bedNotFound: () => domainError('NOT_FOUND', 'Bed not found'),
  plantingNotFound: () => domainError('NOT_FOUND', 'Planting not found'),
  plantingNotInBed: () => domainError('VALIDATION_ERROR', 'That planting is not in this bed'),
  entryNotFound: () => domainError('NOT_FOUND', 'Journal entry not found'),
  idTaken: () => domainError('CONFLICT', 'Another journal entry has that id'),
  photoNotFound: () => domainError('NOT_FOUND', 'Photo not found'),
  future: () => domainError('VALIDATION_ERROR', 'The day cannot be in the future'),
  notAPhoto: () => domainError('VALIDATION_ERROR', 'Choose a JPEG, PNG, or WebP photo'),
  tooLarge: () => domainError('VALIDATION_ERROR', 'A photo can be at most 5 MB', 413),
  tooMany: () =>
    domainError('VALIDATION_ERROR', `An entry can hold at most ${JOURNAL_PHOTOS_PER_ENTRY} photos`),
  storeFailed: () => domainError('SERVICE_UNAVAILABLE', 'The photo could not be saved; try again'),
} as const;

/** Where journal entries and what their photos are kept; the repository implements it. */
export interface JournalStore {
  /**
   * A page of the property's entries with their photos, newest day first: at
   * least `pageEntries` before `filter.before`, to the end of the last one's day.
   *
   * @returns `olderBefore`: the day the next page starts before; `null` at the first entry.
   */
  listEntries(
    gardenId: string,
    filter: JournalFilter,
    pageEntries: number,
  ): Promise<{ entries: JournalEntryDto[]; olderBefore: string | null }>;
  getEntry(gardenId: string, id: string): Promise<JournalEntryDto | null>;
  /**
   * Writes an entry, under `id` when given.
   *
   * @returns The entry's id; `null` when an entry already has `id`.
   */
  insertEntry(input: {
    id?: string;
    gardenId: string;
    bedId: string | null;
    plantingId: string | null;
    writtenOn: string;
    note: string;
    authorId: string;
  }): Promise<string | null>;
  updateEntry(
    gardenId: string,
    id: string,
    patch: { writtenOn?: string; note?: string; bedId?: string | null; plantingId?: string | null },
  ): Promise<void>;
  /** Deletes the entry and its photos' rows; their bytes go through the outbox. */
  deleteEntry(gardenId: string, id: string): Promise<void>;
  insertPhoto(input: {
    entryId: string;
    gardenId: string;
    contentType: string;
    byteSize: number;
  }): Promise<string>;
  /** @returns `null` when the property has no such photo. */
  getPhoto(gardenId: string, photoId: string): Promise<{ id: string; contentType: string } | null>;
  deletePhoto(gardenId: string, photoId: string): Promise<void>;
}

/**
 * Where photos' bytes are kept: Postgres or an S3 bucket, as the operator
 * chooses. A photo is named by its property and its own id.
 */
export interface PhotoStore {
  put(gardenId: string, photoId: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** @returns `null` when the store has no such photo. */
  get(gardenId: string, photoId: string): Promise<Uint8Array | null>;
}

/** Beds and plantings of a property, to check what an entry is about. */
export interface JournalPlaces {
  bedInGarden(gardenId: string, bedId: string): Promise<boolean>;
  /**
   * The bed a planting of this property is in.
   *
   * @returns The bed's id; `null` when the planting is not in a bed;
   *   `undefined` when the property has no such planting.
   */
  plantingBed(gardenId: string, plantingId: string): Promise<string | null | undefined>;
}

/** The property's pest sightings, which the journal lists beside its notes (ADR 0051). */
export interface SightingReader {
  listSightings(gardenId: string, bedId?: string): Promise<PestSightingDto[]>;
}

/** A journal narrowed to one bed or one planting. */
export interface JournalFilter {
  bedId?: string;
  plantingId?: string;
  /** Only what was written before this day (`YYYY-MM-DD`): an older page. */
  before?: string;
}

/** A photo's bytes and their type, to serve. */
export interface JournalPhotoFile {
  bytes: Uint8Array;
  contentType: string;
}

/** The day after `today` (YYYY-MM-DD): a member a time zone ahead may already be there. */
function dayAfter(today: string): string {
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** What {@link JournalService} reads and writes through, by name. */
export interface JournalServiceDeps {
  memberships: MembershipReader;
  store: JournalStore;
  places: JournalPlaces;
  sightings: SightingReader;
  photos: PhotoStore;
}

/**
 * A property's journal: dated notes on the property, a bed, or a planting,
 * with photos, and its pest sightings beside them. Members read; owners and
 * collaborators write. Where a method takes `today`, it is the server's date;
 * an entry may be dated up to a day after it. Errors are {@link JOURNAL_ERRORS}.
 *
 * @see ADR 0063
 */
export class JournalService {
  constructor(private readonly deps: JournalServiceDeps) {}

  /**
   * A page of the journal, newest first; with a bed or planting, only what is
   * about it. Sightings come for the same days as the page's notes.
   */
  async list(gardenId: string, userId: string, filter: JournalFilter = {}): Promise<JournalDto> {
    const role = await this.access(gardenId, userId, 'view');
    const [page, sightings] = await Promise.all([
      this.deps.store.listEntries(gardenId, filter, JOURNAL_PAGE_ENTRIES),
      this.deps.sightings.listSightings(gardenId, filter.bedId),
    ]);
    const { before } = filter;
    const { olderBefore } = page;
    const onPage = (s: PestSightingDto) =>
      (!filter.plantingId || s.plantingId === filter.plantingId) &&
      (!before || s.seenOn < before) &&
      (!olderBefore || s.seenOn >= olderBefore);
    return {
      myRole: role as JournalDto['myRole'],
      entries: page.entries,
      sightings: sightings.filter(onPage),
      olderBefore,
    };
  }

  /**
   * Writes an entry. With a planting and no bed, it is about the planting's bed too.
   * Sent again with the same `id`, it returns the entry already written.
   *
   * @param today - The server's date, `YYYY-MM-DD`.
   * @throws `FORBIDDEN` for a viewer; `NOT_FOUND` for a non-member or an
   *   unknown bed or planting; `VALIDATION_ERROR` for a planting in another
   *   bed or a day more than one after `today`; `CONFLICT` for an `id`
   *   another property's entry has.
   */
  async write(
    gardenId: string,
    userId: string,
    input: JournalEntryCreate,
    today: string,
  ): Promise<JournalEntryDto> {
    await this.access(gardenId, userId, 'edit');
    if (input.writtenOn > dayAfter(today)) throw JOURNAL_ERRORS.future();
    const subject = await this.subject(gardenId, input.bedId, input.plantingId ?? null);
    const id = await this.deps.store.insertEntry({
      ...(input.id ? { id: input.id } : {}),
      gardenId,
      ...subject,
      writtenOn: input.writtenOn,
      note: input.note,
      authorId: userId,
    });
    if (id) return this.readBack(gardenId, id);
    // Only a device's id is ever already taken: a note it sent before.
    const sent = input.id ? await this.deps.store.getEntry(gardenId, input.id) : null;
    if (!sent) throw JOURNAL_ERRORS.idTaken();
    return sent;
  }

  /**
   * Changes an entry's day, note, bed, or planting. A new planting with no
   * bed given moves the entry to that planting's bed. Throws as {@link write}.
   */
  async change(
    gardenId: string,
    userId: string,
    { id, patch }: { id: string; patch: JournalEntryPatch },
    today: string,
  ): Promise<JournalEntryDto> {
    await this.access(gardenId, userId, 'edit');
    const current = await this.deps.store.getEntry(gardenId, id);
    if (!current) throw JOURNAL_ERRORS.entryNotFound();
    if (patch.writtenOn && patch.writtenOn > dayAfter(today)) throw JOURNAL_ERRORS.future();
    const moves = patch.bedId !== undefined || patch.plantingId !== undefined;
    const subject = moves
      ? await this.subject(
          gardenId,
          patch.bedId,
          patch.plantingId === undefined ? current.plantingId : patch.plantingId,
        )
      : {};
    await this.deps.store.updateEntry(gardenId, id, {
      ...(patch.writtenOn ? { writtenOn: patch.writtenOn } : {}),
      ...(patch.note ? { note: patch.note } : {}),
      ...subject,
    });
    return this.readBack(gardenId, id);
  }

  /** Deletes an entry and its photos. */
  async remove(gardenId: string, userId: string, id: string): Promise<void> {
    await this.access(gardenId, userId, 'edit');
    if (!(await this.deps.store.getEntry(gardenId, id))) throw JOURNAL_ERRORS.entryNotFound();
    await this.deps.store.deleteEntry(gardenId, id);
  }

  /**
   * Adds a photo to an entry. Its type is read from its bytes.
   *
   * @throws As {@link write}, and `VALIDATION_ERROR` for a file that is not a
   *   JPEG, PNG, or WebP image, one over 5 MB (status 413), or an entry that
   *   already holds 10; `SERVICE_UNAVAILABLE` when the photo store fails.
   */
  async addPhoto(
    gardenId: string,
    userId: string,
    entryId: string,
    bytes: Uint8Array,
  ): Promise<JournalEntryDto> {
    await this.access(gardenId, userId, 'edit');
    const entry = await this.deps.store.getEntry(gardenId, entryId);
    if (!entry) throw JOURNAL_ERRORS.entryNotFound();
    if (entry.photos.length >= JOURNAL_PHOTOS_PER_ENTRY) throw JOURNAL_ERRORS.tooMany();
    if (bytes.byteLength > JOURNAL_PHOTO_MAX_BYTES) throw JOURNAL_ERRORS.tooLarge();
    const contentType = photoType(bytes);
    if (!contentType) throw JOURNAL_ERRORS.notAPhoto();
    const photoId = await this.deps.store.insertPhoto({
      entryId,
      gardenId,
      contentType,
      byteSize: bytes.byteLength,
    });
    try {
      await this.deps.photos.put(gardenId, photoId, bytes, contentType);
    } catch {
      // The row goes again so no photo is listed without its bytes; the
      // outbox then deletes whatever part of it the store kept.
      await this.deps.store.deletePhoto(gardenId, photoId);
      throw JOURNAL_ERRORS.storeFailed();
    }
    return this.readBack(gardenId, entryId);
  }

  /**
   * A photo's bytes, for any member.
   *
   * @throws `NOT_FOUND` for a non-member, or a photo the property or the store lacks.
   */
  async photo(gardenId: string, userId: string, photoId: string): Promise<JournalPhotoFile> {
    await this.access(gardenId, userId, 'view');
    const photo = await this.deps.store.getPhoto(gardenId, photoId);
    if (!photo) throw JOURNAL_ERRORS.photoNotFound();
    const bytes = await this.deps.photos.get(gardenId, photoId);
    if (!bytes) throw JOURNAL_ERRORS.photoNotFound();
    return { bytes, contentType: photo.contentType };
  }

  /** Deletes one photo from its entry. */
  async removePhoto(gardenId: string, userId: string, photoId: string): Promise<void> {
    await this.access(gardenId, userId, 'edit');
    if (!(await this.deps.store.getPhoto(gardenId, photoId))) throw JOURNAL_ERRORS.photoNotFound();
    await this.deps.store.deletePhoto(gardenId, photoId);
  }

  /** @returns The member's role, once they may do this. */
  private async access(gardenId: string, userId: string, access: 'view' | 'edit') {
    return gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      access,
      JOURNAL_ERRORS.viewer,
    ).role;
  }

  /** The bed and planting an entry is about, once both are known to be the property's. */
  private async subject(
    gardenId: string,
    bedId: string | null | undefined,
    plantingId: string | null,
  ): Promise<{ bedId: string | null; plantingId: string | null }> {
    let bed = bedId;
    if (plantingId) {
      const plantingBed = await this.deps.places.plantingBed(gardenId, plantingId);
      if (plantingBed === undefined) throw JOURNAL_ERRORS.plantingNotFound();
      if (bed === undefined) bed = plantingBed;
      else if (bed !== null && plantingBed !== null && bed !== plantingBed) {
        throw JOURNAL_ERRORS.plantingNotInBed();
      }
    }
    if (bed && !(await this.deps.places.bedInGarden(gardenId, bed)))
      throw JOURNAL_ERRORS.bedNotFound();
    return { bedId: bed ?? null, plantingId };
  }

  private async readBack(gardenId: string, id: string): Promise<JournalEntryDto> {
    const entry = await this.deps.store.getEntry(gardenId, id);
    // Only gone if someone deleted it between this request's write and read.
    if (!entry) throw JOURNAL_ERRORS.entryNotFound();
    return entry;
  }
}
