import { defineConfig } from '@playwright/test';

// Carry explicit selection into workers, which have a separate argv.
if (process.argv.some((arg) => arg.endsWith('frame-time.spec.ts')))
  process.env.EDINMAP_FRAME_TEST = '1';

const offline = process.env.EDINMAP_OFFLINE === '1';

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  outputDir: 'build/checks/browser',
  workers: 1,
  projects: [{ name: 'chrome' }],
  timeout: 90000,
  expect: { timeout: 25000 },
  use: {
    baseURL: 'http://127.0.0.1:4387',
    channel: 'chrome',
    ...(offline ? { serviceWorkers: 'block' as const } : {}),
    launchOptions: {
      // Playwright's default sRGB override hides physical HDR displays.
      ...(process.env.EDINMAP_HDR_DISPLAY === '1'
        ? { ignoreDefaultArgs: ['--force-color-profile=srgb'] }
        : {}),
      ...(offline
        ? {
            args: [
              '--disable-background-networking',
              '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
            ],
          }
        : {}),
    },
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4387 --ignore-lock',
    url: 'http://127.0.0.1:4387',
  },
});
