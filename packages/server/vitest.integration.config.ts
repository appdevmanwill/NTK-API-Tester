import { defineConfig } from "vitest/config";

/**
 * REAL SQLite integration suite: actual Express routes + actual Drizzle +
 * in-memory better-sqlite3 via the production connection module (which runs
 * the production migrateDatabase). Only external AI-provider behavior is
 * mocked. Contains ONLY src/__tests__/integration/** — no overlap with the
 * unit or migration suites.
 */
export default defineConfig({
  root: ".",
  test: {
    include: ["src/__tests__/integration/**/*.test.ts"],
    setupFiles: ["./src/__tests__/setup-test-env.ts"],
    // Real encryption uses one filesystem master-key path per working directory.
    // Cold clean installs must not initialize it concurrently across file workers.
    fileParallelism: false,
    globals: true,
  },
});
