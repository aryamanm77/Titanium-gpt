import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const url = 'http://127.0.0.1:5199'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: url,
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5199 --strictPort',
    url,
    reuseExistingServer: true,
  },
})
