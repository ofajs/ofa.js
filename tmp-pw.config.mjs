import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "packages",
  testMatch: "**/test/**/*.spec.js",
  fullyParallel: true,
  reporter: [["line"]],
  use: { baseURL: "http://localhost:3358", trace: "on-first-retry" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    { command: "node scripts/static-server.mjs .", port: 3358, env: { PORT: "3358" } },
    { command: "node scripts/static-server.mjs .", port: 33482, env: { PORT: "33482" } },
  ],
});
