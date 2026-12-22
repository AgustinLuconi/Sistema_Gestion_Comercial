import { defineConfig, devices } from "@playwright/test"

// Frontend (Vite, con proxy de /api) y backend ya levantados por el workflow de e2e.
export default defineConfig({
  testDir: ".",
  // `.e2e.ts` y no `.spec.ts`: así vitest (que busca `*.spec.*` y `*.test.*`) no los toma.
  testMatch: "*.e2e.ts",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
})
