import type { FrostTolerance, WeatherAlertDto } from '@hedgerow/shared-types';

/** A plant in a bed, with what decides whether weather can hurt it. */
export interface AlertPlanting {
  name: string;
  bedName: string | null;
  /** Its bed, so a member can mark it covered for a frost night. */
  bedId?: string | null;
  frostTolerance: FrostTolerance | null;
  /** The top of the crop's growing range, °C. */
  growMaxC: number | null;
}

/**
 * The forecast low at or below which a crop is at risk. A tender crop is hurt
 * by any frost, and a clear night can frost the ground with the air at 1 °C; a
 * half-hardy crop takes a light frost but not a hard one. Hardy crops are not
 * warned about.
 */
const FROST_AT_C: Record<FrostTolerance, number | null> = {
  tender: 1,
  'half-hardy': -2,
  hardy: null,
};

/** The key of a bed covered for a frost night, in the set {@link weatherAlerts} takes. */
export function coverKey(bedId: string, day: string): string {
  return `${bedId}|${day}`;
}

/**
 * Frost and heat alerts for one property: for each, the soonest day in the
 * forecast that puts a plant at risk, and every plant at risk that day.
 * Advice only; nothing is blocked.
 *
 * @param covered - Beds covered for a frost night, by {@link coverKey}. That
 *   night's frost alert lists them under `covered` instead of their plants,
 *   with empty `plantings` when every bed at risk is covered. Heat ignores them.
 * @see ADR 0032
 */
export function weatherAlerts(
  plantings: AlertPlanting[],
  forecast: Record<string, { minC: number; maxC: number }> | null,
  asOf: string,
  covered: ReadonlySet<string> = new Set(),
): WeatherAlertDto[] {
  if (!forecast) return [];
  const days = Object.entries(forecast)
    .filter(([day]) => day >= asOf)
    .sort(([a], [b]) => a.localeCompare(b));
  const alerts: WeatherAlertDto[] = [];
  for (const [day, { minC }] of days) {
    const atRisk = plantings.filter((p) => {
      const limit = p.frostTolerance ? FROST_AT_C[p.frostTolerance] : null;
      return limit != null && minC <= limit;
    });
    if (atRisk.length) {
      const isCovered = (p: AlertPlanting) =>
        p.bedId != null && covered.has(coverKey(p.bedId, day));
      const coveredBeds = coveredBedsOf(atRisk.filter(isCovered));
      alerts.push({
        kind: 'frost',
        date: day,
        tempC: minC,
        plantings: unique(atRisk.filter((p) => !isCovered(p))),
        ...(coveredBeds.length ? { covered: coveredBeds } : {}),
      });
      break;
    }
  }
  for (const [day, { maxC }] of days) {
    const atRisk = plantings.filter((p) => p.growMaxC != null && maxC > p.growMaxC);
    if (atRisk.length) {
      alerts.push({ kind: 'heat', date: day, tempC: maxC, plantings: unique(atRisk) });
      break;
    }
  }
  return alerts;
}

/** Each plant once per bed, in the order given. */
function unique(plantings: AlertPlanting[]): WeatherAlertDto['plantings'] {
  const seen = new Set<string>();
  const out: WeatherAlertDto['plantings'] = [];
  for (const { name, bedName, bedId } of plantings) {
    const key = `${name}\u0000${bedName ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(bedId ? { name, bedName, bedId } : { name, bedName });
  }
  return out;
}

/** Each covered bed once, in the order given. */
function coveredBedsOf(plantings: AlertPlanting[]): NonNullable<WeatherAlertDto['covered']> {
  const beds = new Map<string, string>();
  for (const { bedId, bedName } of plantings) {
    if (bedId && !beds.has(bedId)) beds.set(bedId, bedName ?? '');
  }
  return [...beds].map(([bedId, bedName]) => ({ bedId, bedName }));
}
