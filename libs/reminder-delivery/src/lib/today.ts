import { overlapsThisWeek } from '@hedgerow/planting-calendar';
import {
  CARE_VERBS,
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
// ponytail: cognitive complexity 32 (limit 15); split it when it next changes.
// eslint-disable-next-line sonarjs/cognitive-complexity
export async function todayFor(
  sources: TodaySources,
  userId: string,
  asOf: string,
): Promise<TodayDto> {
  const [year, month, day] = asOf.split('-').map(Number);
  const today = new Date(year!, (month ?? 1) - 1, day ?? 1);
  const tasks: TodayDto['tasks'] = [];
  const gardens: TodayDto['gardens'] = [];
  const alerts: NonNullable<TodayDto['alerts']> = [];
  for (const garden of await sources.gardens(userId)) {
    let overdue = 0;
    let thisWeek = 0;
    try {
      for (const item of await sources.reminders(garden.id, userId, asOf)) {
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
        });
      }
    } catch {
      /* a property the member can no longer open is skipped */
    }
    try {
      for (const entry of await sources.calendar(garden.id, userId)) {
        // A crop already in the ground is not one to start.
        // ponytail: that includes a spring crop whose fall sowing is due; a
        // second planting in one season would need the planting's dates here.
        if (entry.planted) continue;
        const { outdoorSow, transplant, fallSow } = entry.windows;
        if (!overlapsThisWeek([outdoorSow, transplant, fallSow], today)) {
          continue;
        }
        thisWeek += 1;
        tasks.push({
          gardenId: garden.id,
          gardenName: garden.name,
          kind: 'thisWeek',
          title: `Start ${plantName(entry)}`,
          bedName: null,
        });
      }
    } catch {
      /* calendar windows are optional here */
    }
    try {
      for (const alert of await sources.weather(garden.id, asOf)) {
        alerts.push({ ...alert, gardenId: garden.id, gardenName: garden.name });
      }
    } catch {
      /* no forecast, no alert: the rest of Today still shows */
    }
    gardens.push({ id: garden.id, overdue, thisWeek });
  }
  return { tasks, gardens, alerts };
}
