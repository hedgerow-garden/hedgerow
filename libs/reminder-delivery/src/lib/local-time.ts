/**
 * The calendar day and hour a moment falls on in a time zone, so each member
 * hears from Hedgerow at the same hour of their own day (ADR 0061).
 *
 * @param now - The moment.
 * @param timeZone - An IANA zone such as `Europe/London`. Null, or a name this
 *   runtime does not know, means the server's own zone (`TZ`).
 * @returns `day` as `YYYY-MM-DD`, and `hour` from 0 to 23.
 */
export function localTime(now: Date, timeZone: string | null): { day: string; hour: number } {
  const parts = partsIn(now, timeZone) ?? partsIn(now, undefined);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts?.find((p) => p.type === type)?.value ?? '';
  return {
    day: `${part('year')}-${part('month')}-${part('day')}`,
    // hourCycle h23 gives 0 to 23; some runtimes still say 24 at midnight.
    hour: Number(part('hour')) % 24,
  };
}

function partsIn(now: Date, timeZone: string | null | undefined) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone ?? undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    // An unknown zone name: the caller falls back to the server's.
    return null;
  }
}
