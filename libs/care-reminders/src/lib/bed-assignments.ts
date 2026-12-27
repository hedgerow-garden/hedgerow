import { gardenAccess } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { CARE_ERRORS } from './domain-error';

/** Where each bed's assignee is kept. */
export interface BedAssigneeStore {
  /**
   * @param userId - The member to look after the bed; `null` for the whole household.
   * @returns False when the property has no such bed.
   */
  setAssignee(gardenId: string, bedId: string, userId: string | null): Promise<boolean>;
}

/**
 * Chooses the member who looks after a bed, so its tasks are sent to them
 * and labelled with their name for everyone else. Owners and collaborators
 * only.
 *
 * @see ADR 0062
 */
export class BedAssignmentService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly store: BedAssigneeStore,
  ) {}

  /**
   * @param assigneeId - A member of the property, or `null` to share the bed again.
   * @throws `NOT_FOUND` for a non-member or a bed of another property,
   *   `FORBIDDEN` for a viewer, `VALIDATION_ERROR` for an assignee who is not a member.
   */
  async assign(
    gardenId: string,
    userId: string,
    bedId: string,
    assigneeId: string | null,
  ): Promise<void> {
    gardenAccess(await this.memberships.get(gardenId, userId), 'edit', CARE_ERRORS.viewerAssigns);
    if (assigneeId && !(await this.memberships.get(gardenId, assigneeId))) {
      throw CARE_ERRORS.assigneeNotMember();
    }
    if (!(await this.store.setAssignee(gardenId, bedId, assigneeId))) {
      throw CARE_ERRORS.bedNotFound();
    }
  }
}
