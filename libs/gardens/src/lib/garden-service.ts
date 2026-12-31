import type { ClimateFacts, ClimateLookup, FrostRisk } from '@hedgerow/garden-place';
import type {
  GardenCreateDto,
  GardenDetailDto,
  GardenPatchDto,
  GardenRole,
  GardenSummaryDto,
  GardenWriteDto,
  MemberDto,
  MonthDayDto,
  PageDto,
  PlaceCandidateDto,
} from '@hedgerow/shared-types';
import { frostRare, gardenAccess } from '@hedgerow/shared-types';
import type { GardenStore, MemberStore } from './ports';
import { domainError } from './domain-error';
import { validateSiteProfile } from './site-profile';

const SEASON_UPDATED = 'Growing zone and frost dates were updated from this address.';
const SEASON_FROST_FREE =
  'Growing zone was updated from this address. It rarely frosts here, so sowing times follow the monthly temperatures.';
const SEASON_PARTIAL =
  'This place was saved. Enter the growing zone and frost dates that could not be determined.';

/**
 * Properties: create, list, read, change, and delete, each checked against the
 * member's role on it (principle V).
 */
export class GardenService {
  constructor(
    private readonly gardens: GardenStore,
    private readonly memberships: MemberStore,
    private readonly climate: ClimateLookup | null = null,
  ) {}

  async create(actorId: string, dto: GardenCreateDto): Promise<GardenWriteDto> {
    const name = requireName(dto.name);
    const nameNormalized = normalizeName(name);
    validateNotes(dto.notes);
    // A property may have no place (#506): its zone and frost dates are then typed in.
    const place = dto.place == null ? null : requirePlace(dto.place);
    const season = place ? await this.seasonFrom(place, dto) : typedSeason(dto, null);
    const taken = await this.gardens.findOwnedByNormalizedName(actorId, nameNormalized);
    if (taken) {
      throw domainError('CONFLICT', 'You already own a garden with that name');
    }
    const garden = await this.gardens.createOwned({
      ownerId: actorId,
      name,
      nameNormalized,
      notes: normalizeNotes(dto.notes ?? null),
      hardinessZone: season.hardinessZone,
      monthlyMeanC: season.monthlyMeanC,
      ...riskColumns(season.frostRisk),
      lengthInches: gardenInches(dto.lengthInches ?? DEFAULT_LENGTH_INCHES),
      widthInches: gardenInches(dto.widthInches ?? DEFAULT_WIDTH_INCHES),
      ...frostColumns(season.lastFrost, season.firstFrost),
      ...(place ? placeColumns(place) : NO_PLACE_COLUMNS),
    });
    return { ...(await this.toDetail(garden, actorId)), seasonNotice: season.seasonNotice };
  }

  async list(actorId: string, page = 1, pageSize = 20): Promise<PageDto<GardenSummaryDto>> {
    const safePage = Math.max(1, page);
    const safeSize = Math.min(100, Math.max(1, pageSize));
    const result = await this.gardens.listForUser(actorId, safePage, safeSize);
    const counts = await this.gardens.countsForGardenIds(result.items.map((g) => g.id));
    return {
      items: result.items.map((g) => {
        const c = counts.get(g.id) ?? { bedCount: 0, placementCount: 0, beds: [] };
        return {
          id: g.id,
          name: g.name,
          hardinessZone: g.hardinessZone,
          myRole: g.myRole,
          bedCount: c.bedCount,
          placementCount: c.placementCount,
          plan: { lengthInches: g.lengthInches, widthInches: g.widthInches, beds: c.beds },
        };
      }),
      page: result.page,
      pageSize: result.pageSize,
      totalCount: result.totalCount,
    };
  }

  async get(actorId: string, gardenId: string): Promise<GardenDetailDto> {
    const membership = await this.memberships.get(gardenId, actorId);
    if (!membership) throw domainError('NOT_FOUND', 'Garden not found');
    const garden = await this.gardens.getById(gardenId);
    if (!garden) throw domainError('NOT_FOUND', 'Garden not found');
    return this.toDetail(garden, actorId);
  }

  async patch(actorId: string, gardenId: string, dto: GardenPatchDto): Promise<GardenWriteDto> {
    gardenAccess(await this.memberships.get(gardenId, actorId), 'edit', () =>
      domainError('FORBIDDEN', 'Viewers cannot update this garden'),
    );
    const garden = await this.gardens.getById(gardenId);
    if (!garden) throw domainError('NOT_FOUND', 'Garden not found');

    const nextName = dto.name !== undefined ? requireName(dto.name) : garden.name;
    if (dto.notes !== undefined) validateNotes(dto.notes);
    const nextPlace = dto.place !== undefined ? requirePlace(dto.place) : null;
    const season = nextPlace ? await this.seasonFrom(nextPlace, dto) : null;
    const site = season ?? siteAfterPatch(garden, dto);
    validateSiteProfile({
      ...site,
      latitude: nextPlace ? nextPlace.latitude : garden.latitude,
    });
    const nameNormalized = normalizeName(nextName);
    await this.assertNameFree(garden, nameNormalized);

    const updated = await this.gardens.update(garden.id, {
      name: nextName,
      nameNormalized,
      notes: dto.notes !== undefined ? normalizeNotes(dto.notes) : garden.notes,
      hardinessZone: site.hardinessZone,
      lengthInches:
        dto.lengthInches !== undefined ? gardenInches(dto.lengthInches) : garden.lengthInches,
      widthInches:
        dto.widthInches !== undefined ? gardenInches(dto.widthInches) : garden.widthInches,
      ...frostColumns(site.lastFrost, site.firstFrost),
      ...(season ? { monthlyMeanC: season.monthlyMeanC, ...riskColumns(season.frostRisk) } : {}),
      ...(nextPlace ? placeColumns(nextPlace) : {}),
    });
    if (!updated) throw domainError('NOT_FOUND', 'Garden not found');
    return {
      ...(await this.toDetail(updated, actorId)),
      seasonNotice: season?.seasonNotice ?? null,
    };
  }

  /** Refuses a rename to a name the owner already uses for another property. */
  private async assertNameFree(
    garden: { id: string; ownerId: string; nameNormalized: string },
    nameNormalized: string,
  ) {
    if (nameNormalized === garden.nameNormalized) return;
    const taken = await this.gardens.findOwnedByNormalizedName(
      garden.ownerId,
      nameNormalized,
      garden.id,
    );
    if (taken) throw domainError('CONFLICT', 'The owner already has a garden with that name');
  }

  async remove(actorId: string, gardenId: string): Promise<void> {
    gardenAccess(await this.memberships.get(gardenId, actorId), 'own', () =>
      domainError('FORBIDDEN', 'Only the owner can delete this garden'),
    );
    await this.gardens.hardDelete(gardenId);
  }

  private async toDetail(
    garden: {
      id: string;
      ownerId: string;
      name: string;
      notes: string | null;
      hardinessZone: number | null;
      lastFrostMonth: number | null;
      lastFrostDay: number | null;
      firstFrostMonth: number | null;
      firstFrostDay: number | null;
      monthlyMeanC?: number[] | null;
      lateLastFrostMonth?: number | null;
      lateLastFrostDay?: number | null;
      earlyFirstFrostMonth?: number | null;
      earlyFirstFrostDay?: number | null;
      lengthInches: number;
      widthInches: number;
      formattedAddress?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      placeId?: string | null;
      countryCode?: string | null;
      updatedAt: Date | string;
    },
    actorId: string,
  ): Promise<GardenDetailDto> {
    const members = await this.memberships.listMembers(garden.id);
    const mine = members.find((m) => m.userId === actorId);
    if (!mine) throw domainError('NOT_FOUND', 'Garden not found');
    const counts = await this.gardens.countsForGardenIds([garden.id]);
    const c = counts.get(garden.id) ?? { bedCount: 0, placementCount: 0, beds: [] };
    return {
      id: garden.id,
      name: garden.name,
      notes: garden.notes,
      hardinessZone: garden.hardinessZone,
      lastFrost: toMonthDay(garden.lastFrostMonth, garden.lastFrostDay),
      firstFrost: toMonthDay(garden.firstFrostMonth, garden.firstFrostDay),
      frostFree:
        garden.lastFrostMonth == null &&
        garden.firstFrostMonth == null &&
        frostRare(garden.monthlyMeanC),
      monthlyMeanC: garden.monthlyMeanC ?? null,
      frostRisk: storedRisk(garden),
      lengthInches: garden.lengthInches,
      widthInches: garden.widthInches,
      myRole: mine.role as GardenRole,
      ownerUserId: garden.ownerId,
      members: members.map(toMember),
      updatedAt: toIso(garden.updatedAt),
      bedCount: c.bedCount,
      placementCount: c.placementCount,
      place: storedPlace(garden),
    };
  }

  private async seasonFrom(
    place: PlaceCandidateDto,
    dto: {
      hardinessZone?: number | null;
      lastFrost?: MonthDayDto | null;
      firstFrost?: MonthDayDto | null;
    },
  ): Promise<{
    hardinessZone: number | null;
    lastFrost: MonthDayDto | null;
    firstFrost: MonthDayDto | null;
    monthlyMeanC: number[] | null;
    frostRisk: FrostRisk | null;
    seasonNotice: string | null;
  }> {
    if (!this.climate) return typedSeason(dto, place.latitude);
    let facts: ClimateFacts = NO_CLIMATE;
    try {
      facts = await this.climate.lookup(place);
    } catch {
      facts = NO_CLIMATE;
    }
    const frost = facts.lastFrost != null && facts.firstFrost != null;
    const frostFree = !frost && frostRare(facts.monthlyMeanC);
    const seasonNotice =
      facts.hardinessZone == null
        ? SEASON_PARTIAL
        : frost
          ? SEASON_UPDATED
          : frostFree
            ? SEASON_FROST_FREE
            : SEASON_PARTIAL;
    return { ...facts, frostRisk: facts.frostRisk ?? null, seasonNotice };
  }
}

/** The zone and frost dates as the household typed them, checked, with no climate looked up. */
function typedSeason(
  dto: {
    hardinessZone?: number | null;
    lastFrost?: MonthDayDto | null;
    firstFrost?: MonthDayDto | null;
  },
  latitude: number | null,
) {
  const lastFrost = dto.lastFrost ?? null;
  const firstFrost = dto.firstFrost ?? null;
  validateSiteProfile({ hardinessZone: dto.hardinessZone, lastFrost, firstFrost, latitude });
  return {
    hardinessZone: dto.hardinessZone ?? null,
    lastFrost,
    firstFrost,
    monthlyMeanC: null,
    frostRisk: null,
    seasonNotice: null,
  };
}

const NO_CLIMATE: ClimateFacts = {
  hardinessZone: null,
  lastFrost: null,
  firstFrost: null,
  monthlyMeanC: null,
};

const HALF_FOOT_INCHES = 6;
const DEFAULT_LENGTH_INCHES = 240;
const DEFAULT_WIDTH_INCHES = 120;
const MAX_GARDEN_INCHES = 2400;

function gardenInches(inches: number): number {
  const snapped = Math.round(inches / HALF_FOOT_INCHES) * HALF_FOOT_INCHES;
  return Math.min(MAX_GARDEN_INCHES, Math.max(HALF_FOOT_INCHES, snapped));
}

function requireName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw domainError('VALIDATION_ERROR', 'Garden name is required');
  if (trimmed.length > 120) {
    throw domainError('VALIDATION_ERROR', 'Garden name must be at most 120 characters');
  }
  return trimmed;
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function normalizeNotes(notes: string | null): string | null {
  if (notes == null) return null;
  const t = notes.trim();
  return t.length === 0 ? null : t;
}

function validateNotes(notes: string | null | undefined): void {
  if (notes != null && notes.length > 4000) {
    throw domainError('VALIDATION_ERROR', 'Notes must be at most 4000 characters');
  }
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function requirePlace(place: PlaceCandidateDto): PlaceCandidateDto {
  const formattedAddress = place.formattedAddress?.trim() ?? '';
  const placeId = place.placeId?.trim() ?? '';
  const latitude = place.latitude;
  const longitude = place.longitude;
  if (
    !formattedAddress ||
    formattedAddress.length > 300 ||
    !placeId ||
    placeId.length > 300 ||
    typeof latitude !== 'number' ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw domainError('VALIDATION_ERROR', 'A confirmed garden address is required');
  }
  return { ...place, formattedAddress, placeId };
}

const NO_PLACE_COLUMNS = {
  formattedAddress: null,
  latitude: null,
  longitude: null,
  placeId: null,
  countryCode: null,
};

function placeColumns(place: PlaceCandidateDto) {
  return {
    formattedAddress: place.formattedAddress,
    latitude: place.latitude,
    longitude: place.longitude,
    placeId: place.placeId,
    countryCode: storedCountryCode(place.countryCode),
  };
}

/**
 * A country as a property keeps it, for regional pest guidance (ADR 0045).
 *
 * @returns The upper-cased ISO 3166-1 alpha-2 code, or `null` for anything
 *   but two letters.
 */
export function storedCountryCode(raw: string | null | undefined): string | null {
  const country = raw?.trim().toUpperCase() ?? '';
  return /^[A-Z]{2}$/.test(country) ? country : null;
}

function storedPlace(garden: {
  formattedAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  placeId?: string | null;
  countryCode?: string | null;
}): PlaceCandidateDto | null {
  if (
    garden.formattedAddress == null ||
    garden.latitude == null ||
    garden.longitude == null ||
    garden.placeId == null
  ) {
    return null;
  }
  return {
    formattedAddress: garden.formattedAddress,
    latitude: garden.latitude,
    longitude: garden.longitude,
    placeId: garden.placeId,
    postalCode: null,
    countryCode: garden.countryCode ?? null,
  };
}

function toMonthDay(month: number | null, day: number | null): MonthDayDto | null {
  if (month == null || day == null) return null;
  return { month, day };
}

function riskColumns(risk: FrostRisk | null) {
  return {
    lateLastFrostMonth: risk?.lateLastFrost.month ?? null,
    lateLastFrostDay: risk?.lateLastFrost.day ?? null,
    earlyFirstFrostMonth: risk?.earlyFirstFrost.month ?? null,
    earlyFirstFrostDay: risk?.earlyFirstFrost.day ?? null,
  };
}

function storedRisk(garden: {
  lateLastFrostMonth?: number | null;
  lateLastFrostDay?: number | null;
  earlyFirstFrostMonth?: number | null;
  earlyFirstFrostDay?: number | null;
}): GardenDetailDto['frostRisk'] {
  const late = toMonthDay(garden.lateLastFrostMonth ?? null, garden.lateLastFrostDay ?? null);
  const early = toMonthDay(garden.earlyFirstFrostMonth ?? null, garden.earlyFirstFrostDay ?? null);
  return late && early ? { lateLastFrost: late, earlyFirstFrost: early } : null;
}

function frostColumns(last: MonthDayDto | null, first: MonthDayDto | null) {
  return {
    lastFrostMonth: last?.month ?? null,
    lastFrostDay: last?.day ?? null,
    firstFrostMonth: first?.month ?? null,
    firstFrostDay: first?.day ?? null,
  };
}

function toMember(row: {
  userId: string;
  email: string;
  displayName: string | null;
  role: string;
}): MemberDto {
  return {
    userId: row.userId,
    email: row.email,
    displayName: row.displayName,
    role: row.role as GardenRole,
  };
}

/** Zone and frost dates after a patch that keeps the place: each sent value, else the saved one. */
function siteAfterPatch(
  garden: {
    hardinessZone: number | null;
    lastFrostMonth: number | null;
    lastFrostDay: number | null;
    firstFrostMonth: number | null;
    firstFrostDay: number | null;
  },
  dto: GardenPatchDto,
) {
  return {
    hardinessZone: dto.hardinessZone !== undefined ? dto.hardinessZone : garden.hardinessZone,
    lastFrost:
      dto.lastFrost !== undefined
        ? dto.lastFrost
        : toMonthDay(garden.lastFrostMonth, garden.lastFrostDay),
    firstFrost:
      dto.firstFrost !== undefined
        ? dto.firstFrost
        : toMonthDay(garden.firstFrostMonth, garden.firstFrostDay),
  };
}
