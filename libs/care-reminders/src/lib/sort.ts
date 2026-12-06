import type { CareKind, ReminderItemDto, ReminderUrgency } from '@hedgerow/shared-types';

const URGENCY_ORDER: Record<ReminderUrgency, number> = {
  overdue: 0,
  dueToday: 1,
  upcoming: 2,
};

const KIND_ORDER: Record<CareKind, number> = {
  sow: 0,
  harvest: 1,
  water: 2,
  fertilize: 3,
  scout: 4,
};

/**
 * Tasks in the order a member works through them: most urgent first, then by
 * due day, planting, and kind.
 */
export function sortReminders(items: ReminderItemDto[]): ReminderItemDto[] {
  return [...items].sort((a, b) => {
    const byUrgency = URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency];
    if (byUrgency !== 0) return byUrgency;

    const byDate = a.dueOn.localeCompare(b.dueOn);
    if (byDate !== 0) return byDate;

    const byPlanting = a.plantingId.localeCompare(b.plantingId);
    if (byPlanting !== 0) return byPlanting;

    return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  });
}
