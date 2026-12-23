import { defineConfig } from '@playwright/test'

const url = process.env.PLAYWRIGHT_URL || 'http://127.0.0.1:3211'
const engine = process.env.PW_ENGINE === 'webkit' ? 'webkit' : 'chromium'
export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  expect: { timeout: 9000 },
  fullyParallel: false,
  workers: 2,
  use: {
    baseURL: url,
    browserName: engine,
    channel: engine === 'chromium' ? process.env.PW_CHANNEL || undefined : undefined,
    contextOptions: { reducedMotion: 'reduce' },
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 960 } } },
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' },
    },
  ],
  reporter: 'list',
  webServer: process.env.PLAYWRIGHT_URL
    ? undefined
    : {
        command: 'pnpm dev --hostname 127.0.0.1 --port 3211',
        url,
        env: { NEXT_PUBLIC_API_URL: '/gateway', NEXT_TELEMETRY_DISABLED: '1' },
        reuseExistingServer: false,
      },
})
