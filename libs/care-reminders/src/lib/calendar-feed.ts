import { createHash, randomBytes } from 'node:crypto';
import {
  CARE_VERBS,
  addIsoDateDays,
  plantName,
  type CalendarEntryDto,
  type CalendarFeedDto,
  type MonthDayDto,
  type ReminderItemDto,
  type SeasonalWindowDto,
} from '@hedgerow/shared-types';
import { localTime } from '@hedgerow/reminder-delivery';
import { CARE_ERRORS } from './domain-error';

/** Where calendar links are kept: one per member and property, by its token's hash. */
export interface CalendarFeedStore {
  save(userId: string, gardenId: string, tokenHash: string): Promise<void>;
  /** @returns When the member's link was made, or `null` when there is none. */
  madeAt(userId: string, gardenId: string): Promise<Date | null>;
  remove(userId: string, gardenId: string): Promise<void>;
  /**
   * @returns Whose link the hash is, with the member's IANA time zone (`null`
   *   when they have none), or `null` when the link is unknown or revoked.
   */
  resolve(
    tokenHash: string,
  ): Promise<{ userId: string; gardenId: string; timeZone: string | null } | null>;
}

/** What a feed shows, read on each request with the member's own access. */
export interface CalendarFeedSources {
  isMember(gardenId: string, userId: string): Promise<boolean>;
  gardenName(gardenId: string): Promise<string>;
  /** The Tasks page's list as of `asOf`. */
  tasks(gardenId: string, userId: string, asOf: string): Promise<ReminderItemDto[]>;
  /**
   * One page of the current season's calendar.
   *
   * @param page - From 1.
   * @returns The page's entries, and `total`, how many the calendar has in all.
   */
  calendar(
    gardenId: string,
    userId: string,
    page: number,
  ): Promise<{ seasonYear: number; entries: CalendarEntryDto[]; total: number }>;
}

const TOKEN = /^[0-9a-f]{64}$/;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Calendar links: a member subscribes to a property's tasks and sowing
 * windows from a calendar app, which cannot sign in. The link's token is
 * shown once and only its SHA-256 kept.
 *
 * @see ADR 0055
 */
export class CalendarFeedService {
  constructor(
    private readonly feeds: CalendarFeedStore,
    private readonly sources: CalendarFeedSources,
  ) {}

  private async requireMember(userId: string, gardenId: string) {
    if (!(await this.sources.isMember(gardenId, userId))) throw CARE_ERRORS.gardenNotFound();
  }

  /** Whether the member has a link for the property, and since when. */
  async status(userId: string, gardenId: string): Promise<CalendarFeedDto> {
    await this.requireMember(userId, gardenId);
    const madeAt = await this.feeds.madeAt(userId, gardenId);
    return { madeAt: madeAt?.toISOString() ?? null };
  }

  /**
   * A new link, replacing the member's earlier one for the property, which
   * stops working.
   *
   * @returns The token, which cannot be read again.
   */
  async make(userId: string, gardenId: string): Promise<string> {
    await this.requireMember(userId, gardenId);
    const token = randomBytes(32).toString('hex');
    await this.feeds.save(userId, gardenId, hashToken(token));
    return token;
  }

  async turnOff(userId: string, gardenId: string): Promise<void> {
    await this.requireMember(userId, gardenId);
    await this.feeds.remove(userId, gardenId);
  }

  /**
   * The calendar a link shows, as iCalendar text. Its tasks are as of the
   * member's own day, in their time zone, as their reminders are (ADR 0061).
   *
   * @param now - The moment of the request; stamped on each event.
   * @returns `null` for a malformed, unknown, or replaced link, or once its
   *   member has left the property.
   */
  async feed(token: string, now: Date): Promise<string | null> {
    if (!TOKEN.test(token)) return null;
    const link = await this.feeds.resolve(hashToken(token));
    if (!link) return null;
    const { userId, gardenId } = link;
    const asOf = localTime(now, link.timeZone).day;
    const [name, tasks, calendar] = await Promise.all([
      this.sources.gardenName(gardenId),
      this.sources.tasks(gardenId, userId, asOf),
      this.wholeCalendar(gardenId, userId),
    ]);
    return icsCalendar({ gardenId, name, tasks, ...calendar, now });
  }

  /** Every entry of the current season's calendar, page by page (#584). */
  private async wholeCalendar(gardenId: string, userId: string) {
    const first = await this.sources.calendar(gardenId, userId, 1);
    const entries = [...first.entries];
    let page = 1;
    while (entries.length < first.total) {
      page += 1;
      const next = await this.sources.calendar(gardenId, userId, page);
      // The calendar shrank while it was read: what was read is all there is.
      if (next.entries.length === 0) break;
      entries.push(...next.entries);
    }
    return { seasonYear: first.seasonYear, entries };
  }
}

interface FeedEvent {
  uid: string;
  start: string;
  /** The last day, inclusive. */
  end: string;
  summary: string;
  description: string;
}

const WINDOWS = [
  ['indoorStart', (name: string) => `Start ${name} indoors`],
  ['outdoorSow', (name: string) => `Sow ${name}`],
  ['transplant', (name: string) => `Plant out ${name}`],
  ['fallSow', (name: string) => `Sow ${name} for fall`],
] as const;

function isoDay(year: number, md: MonthDayDto): string {
  return `${year}-${String(md.month).padStart(2, '0')}-${String(md.day).padStart(2, '0')}`;
}

function windowEvent(
  window: SeasonalWindowDto,
  seasonYear: number,
): Pick<FeedEvent, 'start' | 'end'> {
  return {
    start: isoDay(seasonYear, window.earliest),
    end: isoDay(window.wrapsYear ? seasonYear + 1 : seasonYear, window.latest),
  };
}

/**
 * A property's calendar: each task on its due day, as the Tasks page lists it,
 * and the season's sowing and planting windows for crops not yet planted, as
 * Today reads them. All-day events, so no time zone is involved.
 */
function icsCalendar(input: {
  gardenId: string;
  name: string;
  tasks: ReminderItemDto[];
  seasonYear: number;
  entries: CalendarEntryDto[];
  now: Date;
}): string {
  const events: FeedEvent[] = [];
  for (const task of input.tasks) {
    // Optional tasks are left out, as Today leaves them out.
    if (task.required === false) continue;
    events.push({
      // Without the date, so a task that moves updates its event.
      uid: `task-${task.kind}-${task.plantingId}`,
      start: task.dueOn,
      end: task.dueOn,
      summary:
        task.kind === 'scout'
          ? `Scout for ${task.commonName}`
          : `${CARE_VERBS[task.kind]} ${plantName(task)}`,
      description: [task.bedName ? `Bed: ${task.bedName}` : '', task.rainNote ?? '']
        .filter(Boolean)
        .join('\n'),
    });
  }
  for (const entry of input.entries) {
    if (entry.planted) continue;
    for (const [kind, title] of WINDOWS) {
      const window = entry.windows[kind];
      if (!window) continue;
      events.push({
        uid: `window-${kind}-${entry.plantId}-${input.seasonYear}-${input.gardenId}`,
        ...windowEvent(window, input.seasonYear),
        summary: title(plantName(entry)),
        description: `Window for the ${input.seasonYear} season`,
      });
    }
  }
  const stamp = input.now.toISOString().replaceAll(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hedgerow//Garden calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${text(`${input.name} (Hedgerow)`)}`,
    // How often a calendar app should fetch it again.
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      `UID:${e.uid}@hedgerow`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${e.start.replaceAll('-', '')}`,
      // All-day events end the day after their last day.
      `DTEND;VALUE=DATE:${addIsoDateDays(e.end, 1).replaceAll('-', '')}`,
      `SUMMARY:${text(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${text(e.description)}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/**
 * A TEXT value (RFC 5545 §3.3.11): backslashes, semicolons, commas, and line breaks escaped,
 * and other control characters dropped, so a name cannot start a line of its own (#514).
 */
function text(value: string): string {
  return (
    value
      .replaceAll(/[\\;,]/g, (c) => `\\${c}`)
      // A lone carriage return ends a line in some calendar apps, as a newline does.
      .replaceAll(/\r\n?|\n/g, String.raw`\n`)
      // TEXT allows a tab but no other control character.
      .replaceAll(/(?!\t)\p{Cc}/gu, '')
  );
}

/** A content line folded at 75 octets, never inside a character (RFC 5545 §3.1). */
function fold(line: string): string {
  const parts: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    // A continuation line starts with a space, which counts toward its 75.
    const limit = parts.length === 0 ? 75 : 74;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
