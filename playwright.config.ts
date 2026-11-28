import { defineConfig, chromium } from '@playwright/test';

// The full Chromium build installed by `bunx playwright install chromium`
// (not the headless shell, which can't load extensions). Resolved by
// Playwright itself so it tracks the installed Playwright version.
const CHROME_EXECUTABLE = chromium.executablePath();

export default defineConfig({
  testDir: './test',
  testMatch: ['**/e2e.test.ts', '**/e2e-popup-behavior.test.ts'],
  timeout: 30000,
  use: {
    headless: false,  // Chrome extensions require non-headless or headed mode
  },
  projects: [
    {
      name: 'chromium',
      use: {
        executablePath: CHROME_EXECUTABLE,
      },
    },
    // Firefox e2e uses geckodriver directly (not playwright's Firefox).
    // Tests in e2e-firefox.test.ts control Firefox via the geckodriver HTTP API.
    // Requires: /usr/bin/firefox-esr and /usr/bin/geckodriver (firefox-esr-geckodriver package).
    {
      name: 'firefox',
      testMatch: ['**/e2e-firefox.test.ts'],
    },
  ],
});
