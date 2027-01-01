import { overlapsThisWeek } from '@hedgerow/planting-calendar';
import {
  CARE_VERBS,
  localDateOf,
  plantName,
  type CalendarEntryDto,
  type GardenRole,
  type ReminderItemDto,
  type TodayDto,
  type WeatherAlertDto,
} from '@hedgerow/shared-types';

/** Where Today's tasks come from; the API wires these to its services. */
export interface TodaySources {
  gardens(userId: string): Promise<{ id: string; name: string; myRole: GardenRole }[]>;
  reminders(gardenId: string, userId: string, asOf: string): Promise<ReminderItemDto[]>;
  calendar(gardenId: string, userId: string): Promise<CalendarEntryDto[]>;
  /** Frost and heat ahead for plants in a property's beds, from `asOf`. */
  weather(gardenId: string, asOf: string): Promise<WeatherAlertDto[]>;
}

/**
 * What a member has to do on a day, across every property: care that is
 * overdue or due, and crops not yet planted whose sowing or planting window
 * is open this week; and frost or heat ahead for plants in beds.
 *
 * @param asOf - The day, `YYYY-MM-DD`.
 */
export async function todayFor(
  sources: TodaySources,
  userId: string,
  asOf: string,
): Promise<TodayDto> {
  const today = localDateOf(asOf);
  // A few properties at once, and each property's sources at once: one after
  // another, 20 properties took seconds (#416), and all at once took the
  // whole database pool (10 connections) from other members' requests.
  // Results keep property order.
  const perGarden = await mapAtMost(await sources.gardens(userId), GARDENS_AT_ONCE, (garden) =>
    gardenToday(sources, garden, { userId, asOf, today }),
  );
  return {
    tasks: perGarden.flatMap((g) => g.tasks),
    gardens: perGarden.map((g) => g.counts),
    alerts: perGarden.flatMap((g) => g.alerts),
  };
}

/** Properties worked on at once: each takes three pool connections at most. */
const GARDENS_AT_ONCE = 3;

/**
 * `work` over every item, at most `limit` at a time, results in item order.
 *
 * @param limit - At least 1.
 */
async function mapAtMost<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

type Garden = Awaited<ReturnType<TodaySources['gardens']>>[number];
type Task = TodayDto['tasks'][number];
type Alert = NonNullable<TodayDto['alerts']>[number];

async function gardenToday(
  sources: TodaySources,
  garden: Garden,
  day: { userId: string; asOf: string; today: Date },
): Promise<{ tasks: Task[]; alerts: Alert[]; counts: TodayDto['gardens'][number] }> {
  const [reminders, calendar, weather] = await Promise.all([
    // A property the member can no longer open is skipped.
    sources.reminders(garden.id, day.userId, day.asOf).catch(() => []),
    // Calendar windows are optional here.
    sources.calendar(garden.id, day.userId).catch(() => []),
    // No forecast, no alert: the rest of Today still shows.
    sources.weather(garden.id, day.asOf).catch(() => []),
  ]);
  const care = careTasks(garden, reminders);
  const starts = startTasks(garden, calendar, day.today);
  return {
    tasks: [...care.tasks, ...starts],
    alerts: weather.map((alert) => ({ ...alert, gardenId: garden.id, gardenName: garden.name })),
    counts: { id: garden.id, overdue: care.overdue, thisWeek: starts.length },
  };
}

/** Required care that is overdue or due today, and how many are overdue. */
function careTasks(garden: Garden, items: ReminderItemDto[]): { tasks: Task[]; overdue: number } {
  const tasks: Task[] = [];
  let overdue = 0;
  for (const item of items) {
    if (item.required === false) continue;
    if (item.urgency === 'overdue') overdue += 1;
    if (item.urgency !== 'overdue' && item.urgency !== 'dueToday') continue;
    tasks.push({
      gardenId: garden.id,
      gardenName: garden.name,
      kind: item.urgency,
      title:
        item.kind === 'scout'
          ? `Scout for ${item.commonName}`
          : `${CARE_VERBS[item.kind]} ${plantName(item)}`,
      bedName: item.bedName ?? null,
      reminder: {
        plantingId: item.plantingId,
        kind: item.kind,
        dueOn: item.dueOn,
        intervalDays: item.intervalDays,
      },
      canEdit: garden.myRole !== 'viewer',
      ...(item.assignee ? { assignee: item.assignee } : {}),
    });
  }
  return { tasks, overdue };
}

/** Crops not yet planted whose sowing or planting window is open this week. */
function startTasks(garden: Garden, entries: CalendarEntryDto[], today: Date): Task[] {
  return (
    entries
      // A crop already in the ground is not one to start.
      // ponytail: that includes a spring crop whose fall sowing is due; a
      // second planting in one season would need the planting's dates here (#566).
      .filter((entry) => !entry.planted)
      .filter(({ windows: { outdoorSow, transplant, fallSow } }) =>
        overlapsThisWeek([outdoorSow, transplant, fallSow], today),
      )
      .map((entry) => ({
        gardenId: garden.id,
        gardenName: garden.name,
        kind: 'thisWeek' as const,
        title: `Start ${plantName(entry)}`,
        bedName: null,
      }))
  );
}
