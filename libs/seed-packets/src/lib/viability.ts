import type { SeedViabilityDto } from '@hedgerow/shared-types';

/**
 * Whether a packet's seed is still good in a season. Seed packed for a season
 * keeps for the crop's keeping time from that season on: packed for 2026 and
 * keeping 3 years, it is good through 2028.
 *
 * @param packedForYear - The season printed on the packet; `null` when not recorded.
 * @param keepsYears - Years the crop's seed keeps stored cool and dry; `null`
 *   when the catalog does not say.
 * @param seasonYear - The season to judge it for.
 * @returns `unknown`, with no last season, when either is missing.
 */
export function seedViability(
  packedForYear: number | null,
  keepsYears: number | null,
  seasonYear: number,
): SeedViabilityDto {
  if (packedForYear === null || keepsYears === null) {
    return { status: 'unknown', goodThrough: null };
  }
  const goodThrough = packedForYear + keepsYears - 1;
  return { status: seasonYear <= goodThrough ? 'good' : 'old', goodThrough };
}
