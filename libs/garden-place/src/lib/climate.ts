import type { PlaceCandidateDto } from '@hedgerow/shared-types';
import type { ClimateFacts, ClimateLookup, MonthDay } from './ports';

/**
 * The frost-free season runs from last frost to first frost. In the north it
 * sits inside one calendar year (last frost earlier); south of the equator it
 * wraps the year end (last frost in spring, later in the calendar year than
 * first frost in autumn). A place with no latitude follows the north.
 */
export function frostInOrder(last: MonthDay, first: MonthDay, latitude?: number | null): boolean {
  const lastKey = last.month * 100 + last.day;
  const firstKey = first.month * 100 + first.day;
  return latitude != null && latitude < 0 ? firstKey < lastKey : lastKey < firstKey;
}

/** Keep both frost dates when they are valid and in order for the hemisphere; otherwise neither. */
export function keepFrostPair(
  last: MonthDay | null,
  first: MonthDay | null,
  latitude?: number | null,
): { last: MonthDay | null; first: MonthDay | null } {
  if (!last || !first) return { last: null, first: null };
  if (!validDay(last) || !validDay(first)) return { last: null, first: null };
  if (!frostInOrder(last, first, latitude)) return { last: null, first: null };
  return { last, first };
}

function validDay(value: MonthDay): boolean {
  return value.month >= 1 && value.month <= 12 && value.day >= 1 && value.day <= 31;
}

/**
 * Climate facts for the fixed test places (Washington, DC and others) without a
 * network; used by tests and the e2e stack, never in production.
 */
export class FixtureClimateLookup implements ClimateLookup {
  async lookup(place: PlaceCandidateDto): Promise<ClimateFacts> {
    // A saved address keeps its place id but not its postal code.
    if (
      (place.countryCode === 'US' && place.postalCode === '20500') ||
      place.placeId === 'fixture-washington'
    ) {
      return {
        hardinessZone: 8,
        lastFrost: { month: 4, day: 15 },
        firstFrost: { month: 10, day: 20 },
        monthlyMeanC: [2, 4, 9, 14, 20, 25, 27, 26, 22, 15, 10, 4],
        frostRisk: {
          lateLastFrost: { month: 5, day: 2 },
          earlyFirstFrost: { month: 10, day: 5 },
        },
      };
    }
    if (place.placeId === 'fixture-honolulu') {
      return {
        hardinessZone: 12,
        lastFrost: null,
        firstFrost: null,
        monthlyMeanC: [23, 23, 23, 24, 25, 26, 27, 27, 27, 26, 25, 24],
      };
    }
    return NO_CLIMATE;
  }
}

const NO_CLIMATE: ClimateFacts = {
  hardinessZone: null,
  lastFrost: null,
  firstFrost: null,
  monthlyMeanC: null,
};

const DAY_MS = 86_400_000;
const MIN_DAYS_PER_YEAR = 300;

/** Day of year in a fixed non-leap year (0–364); 29 February counts as the 28th. */
function dayOfYear(month: number, day: number): number {
  const d = month === 2 && day === 29 ? 28 : day;
  return Math.round((Date.UTC(2023, month - 1, d) - Date.UTC(2023, 0, 1)) / DAY_MS);
}

function monthDayOf(doy: number): MonthDay {
  const date = new Date(Date.UTC(2023, 0, 1) + doy * DAY_MS);
  return { month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** The value at a rank of the sorted values; the callers pass at least one. */
function ranked(values: number[], rank: (length: number) => number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[rank(sorted.length)];
  if (value === undefined) throw new Error('No values to rank');
  return value;
}

function median(values: number[]): number {
  return ranked(values, (n) => Math.floor((n - 1) / 2));
}

/** Nearest-rank percentile (0–1) of `values`. */
function percentile(values: number[], p: number): number {
  return ranked(values, (n) => Math.max(0, Math.ceil(p * n) - 1));
}

/**
 * USDA hardiness zone from a mean annual extreme minimum: 10 °F bands from -60 °F.
 *
 * @param celsius - The mean annual extreme minimum, in °C.
 * @returns A whole zone, 1 to 13.
 */
export function zoneFromMinimum(celsius: number): number {
  const fahrenheit = (celsius * 9) / 5 + 32;
  return Math.min(13, Math.max(1, Math.floor((fahrenheit + 60) / 10) + 1));
}

/**
 * Zone and median frost dates from daily minimum temperatures (°C), one per
 * day, `time` as YYYY-MM-DD. A frost is a minimum at or below 0 °C. Each
 * growing year runs from midwinter to midwinter (1 January in the north, 1
 * July in the south): last frost is the latest frost before midsummer, first
 * frost the earliest after it. A year without one counts as frost-free on that
 * side, so a mostly frost-free place gets no dates. Years with gaps are skipped.
 */
export function climateFromDailyMinimums(
  time: readonly string[],
  minimums: readonly (number | null)[],
  latitude: number,
  means: readonly (number | null)[] = [],
): ClimateFacts {
  const monthlyMeanC = monthlyMeans(time, means);
  const seasonStart = latitude < 0 ? dayOfYear(7, 1) : 0;
  const { coldest, seasons } = tallyDays(time, minimums, seasonStart);

  const minimaOfFullYears = [...coldest.values()]
    .filter((year) => year.days >= MIN_DAYS_PER_YEAR)
    .map((year) => year.min);
  const hardinessZone = minimaOfFullYears.length
    ? zoneFromMinimum(minimaOfFullYears.reduce((a, b) => a + b, 0) / minimaOfFullYears.length)
    : null;

  const full = [...seasons.values()].filter((s) => s.days >= MIN_DAYS_PER_YEAR);
  if (full.length === 0) return { hardinessZone, lastFrost: null, firstFrost: null, monthlyMeanC };
  const lasts = full.map((s) => s.last);
  const firsts = full.map((s) => s.first);
  const last = median(lasts);
  const first = median(firsts);
  const date = (offset: number) => monthDayOf((offset + seasonStart) % 365);
  const lastFrost = last < 0 ? null : date(last);
  const firstFrost = first > 364 ? null : date(first);
  // A frost-free side counts as frost-free, so with both medians set these
  // stay inside the season: the late last frost is at or after the median.
  const frostRisk =
    lastFrost && firstFrost
      ? {
          lateLastFrost: date(percentile(lasts, 0.9)),
          earlyFirstFrost: date(percentile(firsts, 0.1)),
        }
      : null;
  return { hardinessZone, lastFrost, firstFrost, monthlyMeanC, frostRisk };
}

/** A growing year's latest spring frost and earliest autumn frost, as days into it. */
interface FrostSeason {
  last: number;
  first: number;
  days: number;
}

/**
 * Each calendar year's coldest minimum, and each growing year's frosts, from
 * the daily minimums; a day without a reading or a readable date is skipped.
 *
 * @param seasonStart - Day of the year a growing year starts (0, or 1 July in the south).
 */
function tallyDays(
  time: readonly string[],
  minimums: readonly (number | null)[],
  seasonStart: number,
) {
  const coldest = new Map<number, { min: number; days: number }>();
  const seasons = new Map<number, FrostSeason>();
  for (let i = 0; i < time.length; i++) {
    const t = minimums[i];
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(time[i] ?? '');
    if (t == null || !Number.isFinite(t) || !match) continue;
    const year = Number(match[1]);
    const doy = dayOfYear(Number(match[2]), Number(match[3]));
    const calendar = coldest.get(year) ?? { min: Infinity, days: 0 };
    coldest.set(year, { min: Math.min(calendar.min, t), days: calendar.days + 1 });
    const seasonYear = doy < seasonStart ? year - 1 : year;
    const season = seasons.get(seasonYear) ?? { last: -1, first: 365, days: 0 };
    season.days += 1;
    if (t <= 0) markFrost(season, (doy - seasonStart + 365) % 365);
    seasons.set(seasonYear, season);
  }
  return { coldest, seasons };
}

/** A frost `offset` days into the growing year: spring before midsummer, autumn after. */
function markFrost(season: FrostSeason, offset: number) {
  if (offset < 182) season.last = Math.max(season.last, offset);
  else season.first = Math.min(season.first, offset);
}

/** Mean of the daily means in each calendar month, to a tenth; null unless every month has a year's worth. */
function monthlyMeans(time: readonly string[], means: readonly (number | null)[]): number[] | null {
  const months = Array.from({ length: 12 }, () => ({ sum: 0, count: 0 }));
  for (let i = 0; i < time.length; i++) {
    const t = means[i];
    // Undefined for a month outside 1–12, as for a malformed day.
    const month = months[Number(time[i]?.slice(5, 7)) - 1];
    if (t == null || !Number.isFinite(t) || !month) continue;
    month.sum += t;
    month.count += 1;
  }
  if (months.some((m) => m.count < 28)) return null;
  return months.map((m) => Math.round((m.sum / m.count) * 10) / 10);
}

/**
 * Zone and frost dates anywhere, from 30 years of Open-Meteo's historical
 * daily minimums (ERA5 reanalysis, about 10 km cells; no key). A valley or
 * frost pocket colder than its cell gets dates that are too mild; the
 * household can correct them on the property. Each lookup downloads about
 * 11 000 values, so {@link climateLookupFor} shares answers by cell.
 */
export class LiveClimateLookup implements ClimateLookup {
  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async lookup(place: PlaceCandidateDto): Promise<ClimateFacts> {
    const lastYear = this.now().getUTCFullYear() - 1;
    const url = new URL('https://archive-api.open-meteo.com/v1/archive');
    url.searchParams.set('latitude', String(place.latitude));
    url.searchParams.set('longitude', String(place.longitude));
    url.searchParams.set('start_date', `${lastYear - 29}-01-01`);
    url.searchParams.set('end_date', `${lastYear}-12-31`);
    url.searchParams.set('daily', 'temperature_2m_min,temperature_2m_mean');
    url.searchParams.set('timezone', 'auto');
    const body = await fetchJson<{
      daily?: {
        time?: string[];
        temperature_2m_min?: Array<number | null>;
        temperature_2m_mean?: Array<number | null>;
      };
    }>(this.fetchFn, url);
    const time = body?.daily?.time;
    const minimums = body?.daily?.temperature_2m_min;
    if (!time || !minimums || time.length !== minimums.length) return NO_CLIMATE;
    return factsFor(place, time, minimums, body.daily?.temperature_2m_mean ?? []);
  }
}

/** NASA POWER's missing-value marker. */
const POWER_FILL = -999;

/**
 * The same 30 years from NASA POWER (MERRA-2 reanalysis, about 50 km cells;
 * public domain, no key, no usage limits for this volume). For installs whose
 * use does not fit Open-Meteo's non-commercial terms, and as Open-Meteo's
 * fallback (ADR 0028).
 */
export class NasaPowerClimateLookup implements ClimateLookup {
  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async lookup(place: PlaceCandidateDto): Promise<ClimateFacts> {
    const lastYear = this.now().getUTCFullYear() - 1;
    const url = new URL('https://power.larc.nasa.gov/api/temporal/daily/point');
    url.searchParams.set('parameters', 'T2M_MIN,T2M');
    url.searchParams.set('community', 'AG');
    url.searchParams.set('latitude', String(place.latitude));
    url.searchParams.set('longitude', String(place.longitude));
    url.searchParams.set('start', `${lastYear - 29}0101`);
    url.searchParams.set('end', `${lastYear}1231`);
    url.searchParams.set('format', 'JSON');
    const body = await fetchJson<{
      properties?: {
        parameter?: { T2M_MIN?: Record<string, number>; T2M?: Record<string, number> };
      };
    }>(this.fetchFn, url);
    const minByDay = body?.properties?.parameter?.T2M_MIN;
    const meanByDay = body?.properties?.parameter?.T2M ?? {};
    if (!minByDay) return NO_CLIMATE;
    const days = Object.keys(minByDay)
      .filter((d) => /^\d{8}$/.test(d))
      .sort();
    const reading = (t: number | undefined) => (t == null || t <= POWER_FILL ? null : t);
    return factsFor(
      place,
      days.map((d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`),
      days.map((d) => reading(minByDay[d])),
      days.map((d) => reading(meanByDay[d])),
    );
  }
}

/**
 * Asks `primary`, and `secondary` when the primary knows nothing about the
 * place (unreachable, refused, or no data there).
 */
export class FallbackClimateLookup implements ClimateLookup {
  constructor(
    private readonly primary: ClimateLookup,
    private readonly secondary: ClimateLookup,
  ) {}

  async lookup(place: PlaceCandidateDto): Promise<ClimateFacts> {
    const facts = await this.primary.lookup(place);
    const known = facts.hardinessZone != null || facts.monthlyMeanC != null;
    return known ? facts : this.secondary.lookup(place);
  }
}

/** Climate answers kept: a week, and at most this many cells. */
const CLIMATE_CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const CLIMATE_CACHE_ENTRIES = 200;

/**
 * Shares a lookup's answers between places in one 0.1° cell (about the
 * reanalysis cell), for a week. An answer that knows nothing is not kept, so
 * a source that was down is asked again.
 */
export class CachedClimateLookup implements ClimateLookup {
  // A Map keeps insertion order, so its first key is the oldest answer.
  private readonly cache = new Map<string, { at: number; facts: ClimateFacts }>();

  /** @param inner - The source asked on a miss. */
  constructor(
    readonly inner: ClimateLookup,
    private readonly now: () => number = Date.now,
  ) {}

  async lookup(place: PlaceCandidateDto): Promise<ClimateFacts> {
    const key = `${place.latitude.toFixed(1)},${place.longitude.toFixed(1)}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CLIMATE_CACHE_MS) return hit.facts;
    const facts = await this.inner.lookup(place);
    if (facts.hardinessZone == null && facts.monthlyMeanC == null) return facts;
    this.cache.delete(key);
    this.cache.set(key, { at: this.now(), facts });
    for (const oldest of this.cache.keys()) {
      if (this.cache.size <= CLIMATE_CACHE_ENTRIES) break;
      this.cache.delete(oldest);
    }
    return facts;
  }
}

/** One live lookup per source setting, so every request shares its cache. */
const sharedLookups = new Map<string, ClimateLookup>();

/**
 * The climate lookup for `PLACE_PROVIDER` and `CLIMATE_SOURCE`: fixtures for
 * tests; NASA POWER alone with `CLIMATE_SOURCE=nasa-power`; otherwise
 * Open-Meteo, falling back to NASA POWER. Live lookups share answers by cell.
 */
export function climateLookupFor(env: NodeJS.ProcessEnv = process.env): ClimateLookup {
  if (env['PLACE_PROVIDER'] !== 'live') return new FixtureClimateLookup();
  const source = env['CLIMATE_SOURCE'] === 'nasa-power' ? 'nasa-power' : 'open-meteo';
  let lookup = sharedLookups.get(source);
  if (!lookup) {
    lookup = new CachedClimateLookup(
      source === 'nasa-power'
        ? new NasaPowerClimateLookup()
        : new FallbackClimateLookup(new LiveClimateLookup(), new NasaPowerClimateLookup()),
    );
    sharedLookups.set(source, lookup);
  }
  return lookup;
}

async function fetchJson<T>(fetchFn: typeof fetch, url: URL): Promise<T | null> {
  try {
    const response = await fetchFn(url, { signal: AbortSignal.timeout(10_000) });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Facts from a source's daily readings, with the frost pair checked for the hemisphere. */
function factsFor(
  place: PlaceCandidateDto,
  time: readonly string[],
  minimums: readonly (number | null)[],
  means: readonly (number | null)[],
): ClimateFacts {
  const facts = climateFromDailyMinimums(time, minimums, place.latitude, means);
  const pair = keepFrostPair(facts.lastFrost, facts.firstFrost, place.latitude);
  return {
    ...facts,
    lastFrost: pair.last,
    firstFrost: pair.first,
    frostRisk: pair.last ? facts.frostRisk : null,
  };
}
