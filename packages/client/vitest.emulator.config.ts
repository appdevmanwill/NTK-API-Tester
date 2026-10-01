import { defineConfig } from "vitest/config";

/**
 * Access-control emulator suite: real client SDK against the local Firebase
 * Auth + Firestore emulators with the production security rules loaded.
 * Started by the root `test:access` script (firebase emulators:exec); the
 * suite skips itself when the emulator is absent.
 */
export default defineConfig({
  root: ".",
  test: {
    include: ["src/__tests__/firebase-access.emulator.test.ts"],
    environment: "node",
    globals: true,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
