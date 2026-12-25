import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.PW_CHROMIUM ?? undefined;

export default defineConfig({
  testDir: 'tests',
  testMatch: ['e2e/**/*.spec.ts', 'e2e-legacy/**/*.spec.ts'],
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    trace: 'off',
    locale: 'it-IT',
    timezoneId: 'Europe/Rome',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    {
      name: 'legacy',
      testMatch: 'e2e-legacy/**/*.spec.ts',
      use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4174' },
    },
    {
      name: 'v5-mobile',
      testMatch: 'e2e/**/*.spec.ts',
      use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4173' },
    },
  ],
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
    {
      command: 'npx vite legacy --port 4174 --strictPort --config tools/vite.legacy.config.ts',
      port: 4174,
      reuseExistingServer: true,
    },
  ],
});
