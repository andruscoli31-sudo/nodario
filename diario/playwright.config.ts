import { defineConfig, devices } from '@playwright/test';

// Le prove calcolano «oggi» anche fuori dal browser: stesso fuso, o a mezzanotte non tornano.
process.env.TZ = 'Europe/Rome';

const port = Number(process.env.PORT ?? 4173);
const dist = process.env.DIST ?? '../app/dist/diario';

/** Il Diario compilato (`npm run build -w diario`), su un telefono emulato. Ogni prova ha il suo archivio. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  expect: { timeout: 6000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: [['list']],
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    actionTimeout: 8000,
    locale: 'it-IT',
    timezoneId: 'Europe/Rome',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'telefono', testIgnore: 'perf.spec.ts' },
    // Le misure vanno da sole, dopo le altre.
    { name: 'misure', testMatch: 'perf.spec.ts', dependencies: ['telefono'] },
  ],
  webServer: { command: `npx vite preview --outDir ${dist} --port ${port} --strictPort`, port, reuseExistingServer: true },
});
