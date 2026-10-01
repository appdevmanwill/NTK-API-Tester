/**
 * The migration must FAIL LOUDLY when the required unique
 * (api_key_id, model_id) index cannot be created. It must never warn and
 * continue with an invalid schema.
 */
import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { migrateDatabase } from "@ntk/db";

describe("Migration failure behavior (production migrateDatabase)", () => {
  it("throws when the unique index cannot be created (no silent console.warn continuation)", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");

    // Wrap the database so any CREATE UNIQUE INDEX statement fails, the same
    // way a real constraint violation would.
    const sabotaged = new Proxy(sqlite, {
      get(target, prop, receiver) {
        if (prop === "exec") {
          return (sql: string) => {
            if (/CREATE\s+UNIQUE\s+INDEX/i.test(sql)) {
              throw new Error("simulated unique index creation failure");
            }
            return (target.exec as any).call(target, sql);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    expect(() => migrateDatabase(sabotaged as unknown as Database.Database)).toThrow(
      /unique index creation failure|UNIQUE/i
    );

    sqlite.close();
  });

  it("creates the unique index on a database whose duplicates were already cleaned", () => {
    // A legacy DB that already has NO duplicates and NO index: migration must
    // succeed and end with the unique index in place.
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = ON");
    sqlite.exec(`
      CREATE TABLE api_keys (id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, friendly_name TEXT NOT NULL,
        encrypted_key TEXT NOT NULL, masked_key TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'not_tested');
      CREATE TABLE provider_models (id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, api_key_id TEXT,
        model_id TEXT NOT NULL, model_name TEXT NOT NULL, is_free INTEGER DEFAULT 0,
        input_price REAL, output_price REAL, last_checked_at TEXT);
      INSERT INTO api_keys (id, provider_id, friendly_name, encrypted_key, masked_key, status)
        VALUES ('k1', 'openai', 'K', 'e', 'm', 'not_tested');
      INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name, is_free, input_price, output_price, last_checked_at)
        VALUES ('a', 'openai', 'k1', 'm1', 'M1', 0, NULL, NULL, NULL),
               ('b', 'openai', 'k1', 'm2', 'M2', 1, NULL, NULL, NULL);
    `);

    expect(() => migrateDatabase(sqlite)).not.toThrow();

    const index = sqlite.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'unique_api_key_model'"
    ).get();
    expect(index).toBeDefined();
    sqlite.close();
  });
});
