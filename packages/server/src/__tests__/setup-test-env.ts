/**
 * Vitest setup file for every server suite. Must run before any test module
 * imports @ntk/db: it points the production connection module at a
 * throwaway in-memory database so tests never touch data/ntk-api-tester.db
 * and never need to mock @ntk/db.
 */
import { afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Tests cannot inherit an owner's persistent database or encryption key.
process.env.NTK_DB_PATH = ":memory:";
const keyDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ntk-test-key-"));
process.env.NTK_ENCRYPTION_KEY_PATH = path.join(keyDirectory, ".encryption-key");
afterAll(() => {
  if (path.dirname(keyDirectory) !== path.resolve(os.tmpdir())) {
    throw new Error("Refusing to clean an unexpected test-key directory");
  }
  fs.rmSync(keyDirectory, { recursive: true, force: true });
});
