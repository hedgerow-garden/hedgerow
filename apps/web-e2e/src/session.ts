import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { saveCoverage, startCoverage } from './browser-coverage';

export const TEST_PASSWORD = 'password123';
const ORIGIN = 'http://localhost:4200';

/**
 * Contexts the helpers below open on the worker's shared browser, with the
 * test that opened each. Playwright only closes the contexts it creates
 * itself, so without this every signed-in page stayed open until its worker
 * exited, and a full run ran out of memory (#220).
 */
const opened = new Map<BrowserContext, string>();

async function closeContexts(which: (testId: string) => boolean) {
  const done = [...opened].filter(([, testId]) => which(testId)).map(([context]) => context);
  for (const context of done) opened.delete(context);
  await Promise.all(done.flatMap((context) => context.pages().map(saveCoverage)));
  await Promise.all(done.map((context) => context.close()));
}

async function newContext(browser: Browser, locale: string): Promise<BrowserContext> {
  // A hook declared in this module attaches only to the first test file a
  // worker loads (the module is loaded once), so contexts from later files'
  // tests are closed here, when the worker's next test opens one (#229).
  const testId = test.info().testId;
  await closeContexts((id) => id !== testId);
  const context = await browser.newContext({ baseURL: ORIGIN, serviceWorkers: 'block', locale });
  opened.set(context, testId);
  // The maps' tiles come from OpenStreetMap; tests never load the real site.
  // A blank tile stands in for each.
  await context.route(/^https:\/\/tile\.openstreetmap\.org\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_TILE }),
  );
  return context;
}

/** A 1×1 transparent PNG. */
const BLANK_TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test.afterEach(() => closeContexts(() => true));

export function uniqueEmail(prefix = 'e2e'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

type AuthUser = { id: string; email: string; role: string };

function ogSessionFromHeaders(res: {
  headersArray: () => { name: string; value: string }[];
}): string {
  for (const header of res.headersArray()) {
    if (header.name.toLowerCase() !== 'set-cookie') continue;
    const first = header.value.split(';')[0]?.trim() ?? '';
    if (first.toLowerCase().startsWith('og_session=')) {
      return decodeURIComponent(first.slice('og_session='.length));
    }
  }
  throw new Error('register succeeded without og_session cookie');
}

async function registerContext(context: BrowserContext, email: string): Promise<AuthUser> {
  const res = await context.request.post('/api/auth/register', {
    data: { email, password: TEST_PASSWORD, displayName: 'E2E' },
  });
  const text = await res.text();
  expect(res.ok(), text).toBeTruthy();
  await context.addCookies([
    {
      name: 'og_session',
      value: ogSessionFromHeaders(res),
      url: ORIGIN,
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
  const body = JSON.parse(text) as { user: AuthUser };
  await context.addInitScript((user) => {
    sessionStorage.setItem('og_user_id', user.id);
    sessionStorage.setItem('og_role', user.role);
    sessionStorage.setItem('og_authed', '1');
  }, body.user);
  return body.user;
}

export async function signedInContext(
  browser: Browser,
  email = uniqueEmail(),
): Promise<{ context: BrowserContext; email: string }> {
  const page = await signedInPage(browser, email);
  return { context: page.context(), email };
}

/** `locale` is the browser's language and region; dates on the page follow it. */
export async function signedInPage(
  browser: Browser,
  email = uniqueEmail(),
  locale = 'en-US',
): Promise<Page> {
  const context = await newContext(browser, locale);
  await registerContext(context, email);
  const page = await context.newPage();
  await startCoverage(page);
  await page.goto('/gardens');
  await expect(page.getByRole('heading', { name: 'Properties' })).toBeVisible();
  return page;
}

/**
 * Registers over the API, then signs in through the login form like a person.
 * Unlike signedInPage, nothing re-sets the signed-in flag on each load, so
 * signing out behaves as it does for real users.
 */
export async function signedInViaLoginForm(browser: Browser, email = uniqueEmail()): Promise<Page> {
  const context = await newContext(browser, 'en-US');
  const registered = await context.request.post('/api/auth/register', {
    data: { email, password: TEST_PASSWORD, displayName: 'E2E' },
  });
  expect(registered.ok(), await registered.text()).toBeTruthy();
  await context.clearCookies();

  const page = await context.newPage();
  await startCoverage(page);
  await page.goto('/login');
  await page.getByPlaceholder('Email').fill(email);
  await page.getByPlaceholder('Password').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  return page;
}

/**
 * Holds the page's requests to `url` (only those with `method`, when given)
 * until the returned function is called, so a test sees the busy state in
 * between on a fast machine or a slow one. A fixed delay could end before a
 * loaded runner checked for it.
 */
export async function holdRequests(page: Page, url: string, method?: string): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    if (!method || route.request().method() === method) await released;
    await route.fallback();
  });
  return release;
}
