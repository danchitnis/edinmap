import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 90000,
  expect: { timeout: 25000 },
  use: {
    baseURL: 'http://127.0.0.1:4387',
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4387 --ignore-lock',
    url: 'http://127.0.0.1:4387',
  },
});
