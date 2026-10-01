import { defineConfig } from "vitest/config";

/**
 * Server unit + provider contract tests.
 * Non-overlapping with the other suites: excludes integration/** and
 * migration/** test files, which run under their own configs.
 */
export default defineConfig({
  root: ".",
  test: {
    include: ["src/__tests__/**/*.test.ts"],
    exclude: ["src/__tests__/integration/**", "src/__tests__/migration/**"],
    setupFiles: ["./src/__tests__/setup-test-env.ts"],
    globals: true,
  },
});
