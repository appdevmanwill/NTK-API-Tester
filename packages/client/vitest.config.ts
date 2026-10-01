import { defineConfig } from "vitest/config";

/**
 * Client unit tests (pure modules only — no Firebase emulator, no DOM).
 * Emulator-backed suites live in vitest.emulator.config.ts.
 */
export default defineConfig({
  root: ".",
  test: {
    include: ["src/__tests__/**/*.test.ts"],
    exclude: ["src/__tests__/**/*.emulator.test.ts"],
    environment: "node",
    globals: true,
  },
});
