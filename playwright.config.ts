import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['iPhone 15'],
    browserName: 'chromium', // WebKit isn't installed here; iPhone viewport/touch/UA still emulated
    baseURL: 'http://localhost:4173',
    trace: 'off',
    // Use the browser pre-installed in this environment (npm's Playwright expects a newer build).
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
