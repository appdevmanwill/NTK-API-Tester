import { defineConfig } from "vitest/config";

/**
 * Production migration tests: every test executes the real
 * migrateDatabase() from @ntk/db. Contains ONLY src/__tests__/migration/**.
 */
export default defineConfig({
  root: ".",
  test: {
    include: ["src/__tests__/migration/**/*.test.ts"],
    setupFiles: ["./src/__tests__/setup-test-env.ts"],
    globals: true,
  },
});
