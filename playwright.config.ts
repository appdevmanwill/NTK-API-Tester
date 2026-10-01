import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  retries: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:45173",
    screenshot: "off",
    trace: "off",
  },
  globalTeardown: "./scripts/verification-teardown.cjs",
  // Dedicated loopback ports; occupied listeners are errors, never reused.
  // Separate health/readiness gates remove the frontend/backend startup race.
  webServer: [
    {
      command: "node scripts/verification-server.cjs backend",
      url: "http://127.0.0.1:43001/api/health",
      name: "Isolated API", reuseExistingServer: false, timeout: 90000, stdout: "pipe",
    },
    {
      command: "node scripts/verification-server.cjs frontend",
      url: "http://127.0.0.1:45173/api/health",
      name: "Isolated UI", reuseExistingServer: false, timeout: 90000, stdout: "pipe",
    },
  ],
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
  ],
});
