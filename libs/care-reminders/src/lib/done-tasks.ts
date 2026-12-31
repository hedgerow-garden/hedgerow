import { addIsoDateDays, isIsoDate } from '@hedgerow/shared-types';
import type { DoneTaskDto, DoneTaskListDto } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { CARE_ERRORS } from './domain-error';

/** How far back the Recently done list reaches. */
const RECENT_DAYS = 30;
/** The most tasks the Recently done list shows; a glance, not a history. */
export const DONE_LIST_MAX = 100;

/** Where done tasks are read from. */
export interface DoneTaskReader {
  /** @returns The newest `limit` tasks completed on `since` or later, newest first. */
  listDone(gardenId: string, since: string, limit: number): Promise<DoneTaskDto[]>;
}

/**
 * A property's care tasks done in the last 30 days, and by whom, so a
 * household that shares the work can see what is already done: the newest
 * {@link DONE_LIST_MAX}, and whether there were more. Any member.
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
    const since = addIsoDateDays(asOf, -RECENT_DAYS);
    const items = await this.reader.listDone(gardenId, since, DONE_LIST_MAX + 1);
    return { items: items.slice(0, DONE_LIST_MAX), hasMore: items.length > DONE_LIST_MAX };
  }
}
