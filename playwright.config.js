import { defineConfig, devices } from '@playwright/test'
import { port } from './scripts/preview-port.mjs'

// Headless Chromium probes the D-Bus session bus at startup; parallel workers pile up probes that
// stall the host. It needs no bus.
process.env.DBUS_SESSION_BUS_ADDRESS = '/dev/null'

const CHROMIUM_ONLY = ['perf.spec.js']

const MOBILE_ONLY = ['mobile.spec.js']

const DESKTOP_LAYOUT_ONLY = []

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
    locale: 'en-US',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: MOBILE_ONLY,
      use: {
        ...devices['Desktop Chrome'],
        permissions: ['clipboard-read', 'clipboard-write'],
      },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testIgnore: [...CHROMIUM_ONLY, ...MOBILE_ONLY],
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testIgnore: [...CHROMIUM_ONLY, ...MOBILE_ONLY],
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 7'] },
      testIgnore: [...CHROMIUM_ONLY, ...DESKTOP_LAYOUT_ONLY],
    },
    {
      name: 'mobile-safari',
      use: { ...devices['iPhone 14'] },
      testIgnore: [...CHROMIUM_ONLY, ...DESKTOP_LAYOUT_ONLY],
    },
  ],
  webServer: {
    command: 'node scripts/preview-cdn.mjs',
    port,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
