import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  FrostCoverDto,
  CalendarFeedDto,
  CalendarFeedLinkDto,
  GardenCreateDto,
  GardenDetailDto,
  GardenInviteDto,
  GardenMemberPatchDto,
  GardenPatchDto,
  GardenSummaryDto,
  GardenWriteDto,
  NamedBedDto,
  PropertyAreaDto,
  SeasonDto,
  TodayDto,
  TrayDto,
  MemberDto,
  PageDto,
  PlaceCandidateDto,
  PlaceLookupDto,
  PlaceScope,
  RestoreResultDto,
} from '@hedgerow/shared-types';
import { GardenCacheService } from './garden-cache.service';
import { UserFacingError } from '@hedgerow/web-shared-data-access';

const API = '/api';

export class OnlineRequiredError extends UserFacingError {
  readonly code = 'ONLINE_REQUIRED';
  constructor() {
    super('You need to be online to make this change');
    this.name = 'OnlineRequiredError';
  }
}

@Injectable({ providedIn: 'root' })
export class GardensApiService {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(GardenCacheService);

  async today(asOf: string): Promise<TodayDto> {
    const params = new HttpParams().set('asOf', asOf);
    return firstValueFrom(
      this.http.get<TodayDto>(`${API}/gardens/today`, { params, withCredentials: true }),
    );
  }

  /** Marks a bed covered for a frost night, so that night's alert leaves it out (ADR 0032). */
  async coverBed(gardenId: string, cover: FrostCoverDto): Promise<void> {
    await firstValueFrom(
      this.http.put(`${API}/gardens/${gardenId}/frost-covers`, cover, { withCredentials: true }),
    );
  }

  /** Takes a frost cover back. */
  async uncoverBed(gardenId: string, cover: FrostCoverDto): Promise<void> {
    await firstValueFrom(
      this.http.delete(`${API}/gardens/${gardenId}/frost-covers`, {
        body: cover,
        withCredentials: true,
      }),
    );
  }

  async season(gardenId: string): Promise<SeasonDto> {
    return firstValueFrom(
      this.http.get<SeasonDto>(`${API}/gardens/${gardenId}/season`, { withCredentials: true }),
    );
  }

  async closeSeason(gardenId: string): Promise<SeasonDto> {
    return firstValueFrom(
      this.http.post<SeasonDto>(
        `${API}/gardens/${gardenId}/season/close`,
        {},
        { withCredentials: true },
      ),
    );
  }

  async addCompanion(
    gardenId: string,
    body: { plantId: string; otherPlantId: string; kind: string; reason: string },
  ): Promise<SeasonDto> {
    return firstValueFrom(
      this.http.post<SeasonDto>(`${API}/gardens/${gardenId}/season/companions`, body, {
        withCredentials: true,
      }),
    );
  }

  async list(page = 1, pageSize = 20): Promise<PageDto<GardenSummaryDto>> {
    const key = this.cache.listKey({ page, pageSize });
    try {
      const params = new HttpParams().set('page', String(page)).set('pageSize', String(pageSize));
      const result = await firstValueFrom(
        this.http.get<PageDto<GardenSummaryDto>>(`${API}/gardens`, {
          params,
          withCredentials: true,
        }),
      );
      await this.cache.saveList(key, result);
      return result;
    } catch {
      return (await this.cache.getList(key)) ?? { items: [], page, pageSize, totalCount: 0 };
    }
  }

  /** Membership list for the gardens hub: every garden, not one page of 20. */
  async listAll(): Promise<PageDto<GardenSummaryDto>> {
    const pageSize = 100;
    const first = await this.list(1, pageSize);
    if (first.totalCount <= first.items.length) return first;
    const items = [...first.items];
    const pages = Math.max(1, Math.ceil(first.totalCount / Math.max(1, first.pageSize)));
    for (let page = 2; page <= pages; page++) {
      const next = await this.list(page, first.pageSize);
      items.push(...next.items);
    }
    return { ...first, items };
  }

  async detail(id: string): Promise<GardenDetailDto | null> {
    try {
      const detail = await firstValueFrom(
        this.http.get<GardenDetailDto>(`${API}/gardens/${id}`, { withCredentials: true }),
      );
      await this.cache.saveDetail(detail);
      return detail;
    } catch (err) {
      if (isNotFound(err)) {
        await this.cache.deleteDetail(id);
        return null;
      }
      return this.cache.getDetail(id);
    }
  }

  /** @param scope - `area` also finds towns and villages, to centre the pin map on. */
  async lookupPlace(query: string, scope: PlaceScope = 'street'): Promise<PlaceLookupDto> {
    this.assertOnline();
    try {
      return await firstValueFrom(
        this.http.post<PlaceLookupDto>(
          `${API}/places/lookup`,
          { query, scope },
          { withCredentials: true },
        ),
      );
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  /** The place for a point pinned on the map, named after what is around it. */
  async pinPlace(latitude: number, longitude: number): Promise<PlaceCandidateDto> {
    this.assertOnline();
    try {
      return await firstValueFrom(
        this.http.post<PlaceCandidateDto>(
          `${API}/places/pin`,
          { latitude, longitude },
          { withCredentials: true },
        ),
      );
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  async create(body: GardenCreateDto): Promise<GardenWriteDto> {
    this.assertOnline();
    try {
      const created = await firstValueFrom(
        this.http.post<GardenWriteDto>(`${API}/gardens`, body, { withCredentials: true }),
      );
      await this.cache.saveDetail(created);
      return created;
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  async patch(id: string, body: GardenPatchDto): Promise<GardenWriteDto> {
    this.assertOnline();
    try {
      const updated = await firstValueFrom(
        this.http.patch<GardenWriteDto>(`${API}/gardens/${id}`, body, {
          withCredentials: true,
        }),
      );
      await this.cache.saveDetail(updated);
      return updated;
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  async remove(id: string): Promise<void> {
    this.assertOnline();
    try {
      await firstValueFrom(this.http.delete(`${API}/gardens/${id}`, { withCredentials: true }));
      await this.cache.deleteDetail(id);
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  async members(id: string): Promise<MemberDto[]> {
    const res = await firstValueFrom(
      this.http.get<{ members: MemberDto[] }>(`${API}/gardens/${id}/members`, {
        withCredentials: true,
      }),
    );
    return res.members;
  }

  async invite(id: string, body: GardenInviteDto): Promise<MemberDto> {
    this.assertOnline();
    try {
      return await firstValueFrom(
        this.http.post<MemberDto>(`${API}/gardens/${id}/members`, body, {
          withCredentials: true,
        }),
      );
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  async patchMember(id: string, userId: string, body: GardenMemberPatchDto): Promise<MemberDto> {
    this.assertOnline();
    try {
      return await firstValueFrom(
        this.http.patch<MemberDto>(`${API}/gardens/${id}/members/${userId}`, body, {
          withCredentials: true,
        }),
      );
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  async areas(id: string): Promise<PropertyAreaDto[]> {
    return firstValueFrom(
      this.http.get<PropertyAreaDto[]>(`${API}/gardens/${id}/areas`, { withCredentials: true }),
    );
  }

  async createArea(id: string, kind: PropertyAreaDto['kind']): Promise<PropertyAreaDto> {
    this.assertOnline();
    return firstValueFrom(
      this.http.post<PropertyAreaDto>(
        `${API}/gardens/${id}/areas`,
        { kind },
        { withCredentials: true },
      ),
    );
  }

  async renameArea(id: string, areaId: string, name: string): Promise<PropertyAreaDto> {
    this.assertOnline();
    return firstValueFrom(
      this.http.patch<PropertyAreaDto>(
        `${API}/gardens/${id}/areas/${areaId}`,
        { name },
        { withCredentials: true },
      ),
    );
  }

  /** Refused (409) while the area holds beds or trays. */
  async deleteArea(id: string, areaId: string): Promise<void> {
    this.assertOnline();
    await firstValueFrom(
      this.http.delete(`${API}/gardens/${id}/areas/${areaId}`, { withCredentials: true }),
    );
  }

  /**
   * Moves a bed to another area. Online only: the server checks its plants
   * suit the new area, which a queued change could not tell the member.
   */
  async moveBed(
    id: string,
    bed: { id: string; name: string },
    areaId: string,
  ): Promise<NamedBedDto> {
    this.assertOnline();
    return firstValueFrom(
      this.http.patch<NamedBedDto>(
        `${API}/gardens/${id}/beds/${bed.id}`,
        { name: bed.name, areaId },
        { withCredentials: true },
      ),
    );
  }

  async trays(id: string): Promise<TrayDto[]> {
    return firstValueFrom(
      this.http.get<TrayDto[]>(`${API}/gardens/${id}/trays`, { withCredentials: true }),
    );
  }

  async createTray(id: string, name: string): Promise<TrayDto> {
    this.assertOnline();
    return firstValueFrom(
      this.http.post<TrayDto>(`${API}/gardens/${id}/trays`, { name }, { withCredentials: true }),
    );
  }

  async removeMember(id: string, userId: string): Promise<void> {
    this.assertOnline();
    try {
      await firstValueFrom(
        this.http.delete(`${API}/gardens/${id}/members/${userId}`, { withCredentials: true }),
      );
    } catch (err) {
      this.rethrowConnectivity(err);
    }
  }

  /** Whether the member has a calendar link for the property (ADR 0055). */
  async calendarFeed(id: string): Promise<CalendarFeedDto> {
    return firstValueFrom(
      this.http.get<CalendarFeedDto>(`${API}/gardens/${id}/calendar-feed`, {
        withCredentials: true,
      }),
    );
  }

  /** A new calendar link, replacing the member's earlier one; its token is shown once. */
  async makeCalendarFeed(id: string): Promise<CalendarFeedLinkDto> {
    this.assertOnline();
    return firstValueFrom(
      this.http.post<CalendarFeedLinkDto>(
        `${API}/gardens/${id}/calendar-feed`,
        {},
        { withCredentials: true },
      ),
    );
  }

  /**
   * A backup restored as a new property of the member's own (ADR 0056).
   *
   * @param file - A backup archive as the file chosen, sent as it is; or a
   *   version 1 backup file, already parsed.
   */
  async restore(file: unknown): Promise<RestoreResultDto> {
    this.assertOnline();
    const archive = file instanceof Blob;
    return firstValueFrom(
      this.http.post<RestoreResultDto>(`${API}/gardens/restore`, file, {
        withCredentials: true,
        ...(archive ? { headers: { 'Content-Type': 'application/x-tar' } } : {}),
      }),
    );
  }

  async turnOffCalendarFeed(id: string): Promise<void> {
    this.assertOnline();
    await firstValueFrom(
      this.http.delete(`${API}/gardens/${id}/calendar-feed`, { withCredentials: true }),
    );
  }

  private assertOnline() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new OnlineRequiredError();
    }
  }

  private rethrowConnectivity(err: unknown): never {
    if (err instanceof OnlineRequiredError) throw err;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new OnlineRequiredError();
    }
    if (err instanceof HttpErrorResponse && (err.status === 0 || err.status >= 502)) {
      throw new OnlineRequiredError();
    }
    throw err;
  }
}

function isNotFound(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 404;
}
