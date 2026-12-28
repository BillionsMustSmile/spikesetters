import { defineConfig, devices } from '@playwright/test';

const phone = (width: number, height: number) => ({ ...devices['iPhone 13'], viewport: { width, height }, screen: { width, height } });

export default defineConfig({
  testDir: 'tests/browser',
  workers: 3,
  timeout: 60_000,
  reporter: 'list',
  use: { baseURL: 'http://localhost:8799', trace: 'retain-on-failure' },
  webServer: { command: 'node tests/browser/server.mjs', url: 'http://localhost:8799', timeout: 120_000, gracefulShutdown: { signal: 'SIGTERM', timeout: 2000 } },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], permissions: ['clipboard-read', 'clipboard-write'] } },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'] } },
    { name: 'webkit-iphone', use: phone(390, 664) },
    { name: 'webkit-320', use: phone(320, 480) }, // A 320px iPhone with the Safari bars showing.
  ],
});
