import type { TodayTaskDto } from '@hedgerow/shared-types';

export interface TodayGroup {
  gardenId: string;
  gardenName: string;
  /** Care due now: overdue first, then due today. */
  due: TodayTaskDto[];
  /** Crops whose sowing or planting window is open this week. */
  start: TodayTaskDto[];
}

/** Today's tasks by property, in the order the properties first appear. */
export function groupTodayTasks(tasks: TodayTaskDto[]): TodayGroup[] {
  const groups = new Map<string, TodayGroup>();
  for (const task of tasks) {
    let group = groups.get(task.gardenId);
    if (!group) {
      group = { gardenId: task.gardenId, gardenName: task.gardenName, due: [], start: [] };
      groups.set(task.gardenId, group);
    }
    (task.kind === 'thisWeek' ? group.start : group.due).push(task);
  }
  for (const group of groups.values()) {
    group.due.sort((a, b) => Number(b.kind === 'overdue') - Number(a.kind === 'overdue'));
  }
  return [...groups.values()];
}

const URGENCY: Record<TodayTaskDto['kind'], number> = { overdue: 0, dueToday: 1, thisWeek: 2 };

/** Each property's most urgent task: overdue first, then due today, then this week. */
export function nextTaskByGarden(tasks: TodayTaskDto[]): Map<string, TodayTaskDto> {
  const next = new Map<string, TodayTaskDto>();
  for (const task of tasks) {
    const held = next.get(task.gardenId);
    if (!held || URGENCY[task.kind] < URGENCY[held.kind]) next.set(task.gardenId, task);
  }
  return next;
}
