import { gardenAccess, isIsoDate } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { CARE_ERRORS } from './domain-error';

/** Where beds covered against a frost night are kept. */
export interface FrostCoverStore {
  bedInGarden(gardenId: string, bedId: string): Promise<boolean>;
  /** Covering twice is the same as once. */
  cover(bedId: string, day: string): Promise<void>;
  uncover(bedId: string, day: string): Promise<void>;
}

/**
 * Marks a bed covered (row cover, a cold frame) for one frost night, so that
 * night's frost alert leaves it out, or takes the mark back. Owners and
 * collaborators only.
 *
 * @see ADR 0032
 */
export class FrostCoverService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly store: FrostCoverStore,
  ) {}

  /**
   * @throws `VALIDATION_ERROR` for a day that is not YYYY-MM-DD, `NOT_FOUND`
   *   for a non-member or a bed of another property, `FORBIDDEN` for a viewer.
   */
  async cover(gardenId: string, userId: string, bedId: string, day: string): Promise<void> {
    await this.check(gardenId, userId, bedId, day);
    await this.store.cover(bedId, day);
  }

  /** Takes a cover back; the night's alert names the bed's plants again. Throws as {@link cover}. */
  async uncover(gardenId: string, userId: string, bedId: string, day: string): Promise<void> {
    await this.check(gardenId, userId, bedId, day);
    await this.store.uncover(bedId, day);
  }

  private async check(gardenId: string, userId: string, bedId: string, day: string) {
    if (!isIsoDate(day)) throw CARE_ERRORS.dateRequired();
    gardenAccess(await this.memberships.get(gardenId, userId), 'edit', CARE_ERRORS.viewerCovers);
    if (!(await this.store.bedInGarden(gardenId, bedId))) throw CARE_ERRORS.bedNotFound();
  }
}
