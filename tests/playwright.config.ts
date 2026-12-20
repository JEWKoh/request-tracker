import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  // One set of services on fixed ports, and the workflow-down test stops workflow.
  workers: 1,
  fullyParallel: false,
  // A flaky test fails instead of passing on a retry.
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  reporter: process.env.CI
    ? [['github'], ['list'], ['json', { outputFile: 'e2e-report.json' }], ['html', { open: 'never' }]]
    : 'list',
  use: { baseURL: 'http://127.0.0.1:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The static build of web, with demo mode off, the same kind of build GitHub Pages serves.
  webServer: {
    command: 'python3 -m http.server 3000 --bind 127.0.0.1 --directory ../web/out',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
