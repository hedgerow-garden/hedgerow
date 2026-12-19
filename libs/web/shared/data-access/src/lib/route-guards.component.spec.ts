import { afterEach, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthApiService } from './auth-api.service';
import { authGuard } from './auth.guard';
import { adminGuard } from './admin.guard';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'today', canActivate: [authGuard], children: [] },
        { path: 'admin/pipeline', canActivate: [adminGuard], children: [] },
        { path: '**', children: [] },
      ]),
    ],
  });
  return { router: TestBed.inject(Router) };
}

/** Sign in through the service, as the login page does. */
async function signInAs(role: 'member' | 'admin') {
  const done = TestBed.inject(AuthApiService).login('gardener@example.com', 'password123');
  TestBed.inject(HttpTestingController)
    .expectOne('/api/auth/login')
    .flush({ user: { id: 'u1', email: 'gardener@example.com', role } });
  await done;
}

describe('route guards', () => {
  afterEach(() => sessionStorage.clear());

  it.each([
    { who: 'someone signed out', role: null, page: '/today', landsOn: '/login' },
    { who: 'a member', role: 'member', page: '/today', landsOn: '/today' },
    { who: 'someone signed out', role: null, page: '/admin/pipeline', landsOn: '/login' },
    { who: 'a member', role: 'member', page: '/admin/pipeline', landsOn: '/gardens' },
    { who: 'an admin', role: 'admin', page: '/admin/pipeline', landsOn: '/admin/pipeline' },
  ] as const)('sends $who who opens $page to $landsOn', async ({ role, page, landsOn }) => {
    const { router } = setup();
    if (role) await signInAs(role);
    await router.navigateByUrl(page);
    expect(router.url).toBe(landsOn);
  });
});
