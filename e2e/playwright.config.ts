import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests against a running stack: by default the Docker Compose stack on http://localhost:8080
 * (`docker compose --profile app up`), which is what CI starts. Point E2E_BASE_URL elsewhere to test another
 * deployment.
 */
export default defineConfig({
  testDir: 'tests',
  fullyParallel: false,
  forbidOnly: process.env.CI !== undefined,
  retries: process.env.CI !== undefined ? 1 : 0,
  reporter: process.env.CI !== undefined ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: /responsive\.spec\.ts/,
    },
    // The other engines run the journeys and the accessibility pass. The frame-rate measurements and the
    // screenshots stay on Chromium, which is the one that has the profiler.
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testMatch: /(flows|journeys|accessibility|virtual-lab(-experiments)?)\.spec\.ts/,
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testMatch: /(flows|journeys|accessibility|virtual-lab(-experiments)?)\.spec\.ts/,
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /responsive\.spec\.ts/ },
  ],
});
