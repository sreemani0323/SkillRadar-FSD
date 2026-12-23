import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Locally this drives the Edge that Windows already has; CI installs Chromium.
  use: { baseURL: 'http://127.0.0.1:4173', trace: process.env.CI ? 'on-first-retry' : 'off', ...(process.env.CI ? {} : { channel: 'msedge' }) },
  projects: [{ name: 'desktop', use: { viewport: { width: 1280, height: 900 } } }, { name: 'phone', use: { ...devices['Pixel 7'], ...(process.env.CI ? {} : { channel: 'msedge' }) } }],
  webServer: { command: 'npx tsx e2e/server.ts', url: 'http://127.0.0.1:4173/api/health', reuseExistingServer: false },
})
