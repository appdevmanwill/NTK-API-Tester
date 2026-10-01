import Database from "better-sqlite3";
import type { Database as DatabaseType } from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import path from "path";
import fs from "fs";
import * as schema from "./schema";
import { migrateDatabase } from "./migrate";

/**
 * NTK_DB_PATH overrides the database file location (use ":memory:" for a
 * throwaway in-memory database). It exists so the real integration test suite
 * can exercise this exact module against a temporary database instead of
 * mocking @ntk/db. It must be set before this module is first imported.
 */
const DB_PATH = process.env.NTK_DB_PATH || path.join(process.cwd(), "data", "ntk-api-tester.db");

if (DB_PATH !== ":memory:") {
  const DATA_DIR = path.dirname(DB_PATH);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

const sqlite: DatabaseType = new Database(DB_PATH);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

migrateDatabase(sqlite);

export const db = drizzle(sqlite, { schema });
export { sqlite };
