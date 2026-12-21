import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  timeout: 25000,
  expect: { timeout: 4500 },
  use: {
    baseURL: process.env.WIKI_WEB || "http://127.0.0.1:5173",
    launchOptions: { executablePath: process.env.CHROMIUM },
    viewport: { width: 390, height: 844 },
  },
  reporter: "list",
  workers: 1,
});
