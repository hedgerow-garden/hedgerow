import { defineConfig, devices } from '@playwright/test';

const LOAD_SPECS = /-load\.spec\.ts$/;

export default defineConfig({
  testDir: './src',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Every test makes its own user and property, so tests do not share rows.
  // GitHub's runners for public repositories have 4 CPUs.
  workers: 4,
  outputDir: 'test-results',
  reporter: process.env['CI']
    ? [
        ['list'],
        // The load run writes its own report, so it does not replace the main run's.
        [
          'html',
          { open: 'never', outputFolder: process.env['PW_REPORT_DIR'] ?? 'playwright-report' },
        ],
      ]
    : [['list']],
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    // A Chromium already installed on this machine instead of Playwright's
    // download (see CONTRIBUTING.md, "Running the browser tests").
    ...(process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
      ? { launchOptions: { executablePath: process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] } }
      : {}),
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: LOAD_SPECS,
      use: { ...devices['Desktop Chrome'] },
    },
    // The 2 s budgets (ADR 0013) time the page, so they run one at a time:
    // beside three other browsers on a 4-CPU runner they timed the runner
    // instead (#384, #528). CI runs this project after the others.
    {
      name: 'load',
      testMatch: LOAD_SPECS,
      workers: 1,
      // Its own folder: a run cleans only the folders of the projects it runs.
      outputDir: 'test-results/load',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
