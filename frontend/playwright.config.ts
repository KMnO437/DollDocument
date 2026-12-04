import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
const venv = resolve(process.platform === 'win32' ? '../.venv/Scripts/python.exe' : '../.venv/bin/python')
const python = process.env.DOLL_TEST_PYTHON || (existsSync(venv) ? venv : 'python3')
const baseURL = 'http://127.0.0.1:15173'
export default defineConfig({
  testDir: './e2e', workers: 1, timeout: 45000,
  use: {baseURL, launchOptions: {executablePath:process.env.DOLL_TEST_CHROMIUM}},
  webServer: [
    {command: `"${python}" e2e/serve.py`, url:'http://127.0.0.1:18080/api/v1/me/', timeout:60000},
    {command:'node node_modules/vite/bin/vite.js --port 15173 --strictPort', env:{DOLL_DEV_BACKEND:'http://127.0.0.1:18080'}, url:baseURL},
  ],
})
