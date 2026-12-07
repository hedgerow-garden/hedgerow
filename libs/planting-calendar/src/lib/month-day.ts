import type { MonthDayDto } from '@hedgerow/shared-types';

const MS_DAY = 86_400_000;

export interface DatedMonthDay extends MonthDayDto {
  year: number;
}

/**
 * A month and day as one sortable number (month × 100 + day), for comparing
 * days within a year.
 */
export function mdKey(md: MonthDayDto): number {
  return md.month * 100 + md.day;
}

/** `md` in `year`, moved by whole weeks; the result keeps its own year. */
export function addWeeks(md: MonthDayDto, weeks: number, year: number): DatedMonthDay {
  return addDays(md, weeks * 7, year);
}

/**
 * `md` in `year`, moved by days.
 *
 * @param days - Days to move; negative moves back.
 * @returns The moved day with its own year, which may differ from `year`.
 */
export function addDays(md: MonthDayDto, days: number, year: number): DatedMonthDay {
  return fromUtc(Date.UTC(year, md.month - 1, md.day) + days * MS_DAY);
}

function fromUtc(utc: number): DatedMonthDay {
  const d = new Date(utc);
  return {
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    year: d.getUTCFullYear(),
  };
}
