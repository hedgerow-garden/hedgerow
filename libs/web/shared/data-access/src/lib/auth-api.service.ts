import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type {
  PasswordResetOptionsDto,
  SessionDto,
  SessionUserDto,
  Units,
} from '@hedgerow/shared-types';
import { clearDeviceData, recordDeviceOwner } from './device-data';

const API = '/api';

@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private user: SessionUserDto | null = null;
  /** Counts sign-ins, so a reply to a request sent before one can be told apart. */
  private signIns = 0;
  /**
   * True when the last sign-in replaced another member's data on this device.
   * Their gardens may still be held in memory, so the page loads afresh.
   */
  replacedOtherMember = false;
  /** How the signed-in member sees lengths; saved on their account. */
  readonly units = signal<Units>(storedUnits());
  /** Whether pest advice lists conventional products too; saved on their account (ADR 0044). */
  readonly showConventional = signal(storedShowConventional());

  get currentUser() {
    return this.user;
  }

  get signInCount() {
    return this.signIns;
  }

  async login(email: string, password: string) {
    const res = await firstValueFrom(
      this.http.post<SessionDto>(
        `${API}/auth/login`,
        { email, password },
        { withCredentials: true },
      ),
    );
    await this.claimDevice(res.user.id);
    this.persistUser(res.user);
    return res.user;
  }

  async register(email: string, password: string, displayName?: string) {
    const res = await firstValueFrom(
      this.http.post<SessionDto>(
        `${API}/auth/register`,
        { email, password, displayName },
        { withCredentials: true },
      ),
    );
    await this.claimDevice(res.user.id);
    this.persistUser(res.user);
    return res.user;
  }

  async logout() {
    await firstValueFrom(this.http.post(`${API}/auth/logout`, {}, { withCredentials: true })).catch(
      () => undefined,
    );
    this.forget();
    // The next person on this device must not see this member's gardens.
    await clearDeviceData();
  }

  /**
   * Makes this device the member's: whatever another member left here (or
   * anyone, when no owner was recorded) is deleted first.
   */
  private async claimDevice(userId: string) {
    const before = recordDeviceOwner(userId);
    this.replacedOtherMember = before === 'other';
    if (before === 'same') return;
    await clearDeviceData();
    recordDeviceOwner(userId);
  }

  /** Forget the signed-in member in this browser, as when the server ended the session. */
  forget() {
    this.user = null;
    sessionStorage.removeItem('og_user_id');
    sessionStorage.removeItem('og_role');
    sessionStorage.removeItem('og_authed');
    sessionStorage.removeItem('og_units');
    sessionStorage.removeItem('og_conventional');
    this.units.set('imperial');
    this.showConventional.set(false);
  }

  async setUnits(units: Units) {
    await firstValueFrom(
      this.http.put(`${API}/account/units`, { units }, { withCredentials: true }),
    );
    this.units.set(units);
    sessionStorage.setItem('og_units', units);
  }

  /**
   * Shows or hides conventional products in pest advice at once, and saves the
   * choice on the member's account for every device.
   */
  async setShowConventional(show: boolean) {
    this.showConventional.set(show);
    sessionStorage.setItem('og_conventional', show ? '1' : '');
    try {
      await firstValueFrom(
        this.http.put(`${API}/account/conventional-options`, { show }, { withCredentials: true }),
      );
    } catch {
      // Offline or signed out: the page still follows the box; the account
      // keeps its earlier choice until the next save reaches it.
    }
  }

  /** Change the password; the server signs out every other session. */
  async changePassword(currentPassword: string, newPassword: string) {
    await firstValueFrom(
      this.http.put(
        `${API}/account/password`,
        { currentPassword, newPassword },
        { withCredentials: true },
      ),
    );
  }

  /** Delete the account after the password check; this browser forgets it. */
  async deleteAccount(password: string) {
    await firstValueFrom(
      this.http.delete(`${API}/account`, { body: { password }, withCredentials: true }),
    );
    this.forget();
  }

  /** Whether this server can email a password reset link. */
  async resetByEmail(): Promise<boolean> {
    try {
      const res = await firstValueFrom(
        this.http.get<PasswordResetOptionsDto>(`${API}/auth/password-reset`),
      );
      return res.byEmail;
    } catch {
      return false;
    }
  }

  async requestPasswordReset(email: string) {
    await firstValueFrom(this.http.post(`${API}/auth/password-reset`, { email }));
  }

  async resetPassword(token: string, password: string) {
    await firstValueFrom(this.http.post(`${API}/auth/password-reset/confirm`, { token, password }));
  }

  currentUserId(): string | null {
    return this.user?.id ?? sessionStorage.getItem('og_user_id');
  }

  isAuthenticated(): boolean {
    return this.user !== null || Boolean(sessionStorage.getItem('og_authed'));
  }

  isAdmin(): boolean {
    const role = this.user?.role ?? sessionStorage.getItem('og_role');
    return role === 'admin';
  }

  markAuthenticated() {
    sessionStorage.setItem('og_authed', '1');
  }

  private persistUser(user: SessionUserDto) {
    this.signIns += 1;
    this.user = user;
    sessionStorage.setItem('og_user_id', user.id);
    sessionStorage.setItem('og_role', user.role);
    sessionStorage.setItem('og_authed', '1');
    sessionStorage.setItem('og_units', user.units);
    this.units.set(user.units);
    sessionStorage.setItem('og_conventional', user.showConventional ? '1' : '');
    this.showConventional.set(user.showConventional);
  }
}

function storedUnits(): Units {
  try {
    return sessionStorage.getItem('og_units') === 'metric' ? 'metric' : 'imperial';
  } catch {
    return 'imperial';
  }
}

function storedShowConventional(): boolean {
  try {
    return sessionStorage.getItem('og_conventional') === '1';
  } catch {
    return false;
  }
}
