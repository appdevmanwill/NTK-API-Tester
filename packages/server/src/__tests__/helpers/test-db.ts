import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@ntk/db";
import { migrateDatabase } from "@ntk/db";

/**
 * Creates a temporary in-memory database migrated with the REAL production
 * migrateDatabase() and wraps it in a real Drizzle instance.
 *
 * The production CREATE TABLE SQL is intentionally NOT copied here — the
 * helper proves the production migration itself produces the schema.
 */
export function createTestDb() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  migrateDatabase(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}
