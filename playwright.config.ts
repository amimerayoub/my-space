import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  // One browser at a time: the shell writes to IndexedDB and a second worker on
  // a slow disk makes the boot/session assertions race.
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.PREVIEW_URL ?? 'http://localhost:4173',
    viewport: { width: 1280, height: 800 },
    permissions: [],
  },
  webServer: process.env.PREVIEW_URL
    ? undefined
    : {
        command: 'npm run build && npm run preview -- --port 4173 --strictPort',
        port: 4173,
        timeout: 180_000,
        reuseExistingServer: !process.env.CI,
      },
});
