import { defineConfig } from '@playwright/test';
import { defaultSearch, findBrowser } from './src/browser/detect.js';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // Every worker runs a printloupe server and two Chromium processes.
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'line',
  use: {
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: findBrowser(defaultSearch()).path },
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
});
