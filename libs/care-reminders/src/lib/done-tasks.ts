import { addIsoDateDays, isIsoDate } from '@hedgerow/shared-types';
import type { DoneTaskDto, DoneTaskListDto } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { CARE_ERRORS } from './domain-error';

/** How far back the Recently done list reaches. */
const RECENT_DAYS = 30;

/** Where done tasks are read from. */
export interface DoneTaskReader {
  /** @returns Tasks completed on `since` or later, newest first. */
  listDone(gardenId: string, since: string): Promise<DoneTaskDto[]>;
}

/**
 * A property's care tasks done in the last 30 days, and by whom, so a
 * household that shares the work can see what is already done. Any member.
 *
 * @see ADR 0062
 */
export class DoneTaskService {
  constructor(
    private readonly memberships: MembershipReader,
    private readonly reader: DoneTaskReader,
  ) {}

  /**
   * @param asOf - The member's today, YYYY-MM-DD.
   * @throws `VALIDATION_ERROR` for a bad date, `NOT_FOUND` for a non-member.
   */
  async recent(gardenId: string, userId: string, asOf: string): Promise<DoneTaskListDto> {
    if (!isIsoDate(asOf)) throw CARE_ERRORS.dateRequired();
    if (!(await this.memberships.get(gardenId, userId))) throw CARE_ERRORS.gardenNotFound();
    return { items: await this.reader.listDone(gardenId, addIsoDateDays(asOf, -RECENT_DAYS)) };
  }
}
