/**
 * Production legacy-database migration tests.
 *
 * Every test builds a LEGACY database (pre-V8 schema) and then executes the
 * REAL production migrateDatabase() from @ntk/db. No migration SQL is copied
 * into this file.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { migrateDatabase } from "@ntk/db";

/**
 * Legacy (pre-tri-state, pre-access-classification) schema: lacks
 * pricing_classification, access_classification, availability_source,
 * endpoint_protocol, audio capability columns and max_output_tokens on
 * provider_models, plus the newer columns on the other tables.
 */
function createLegacyDb(): Database.Database {
  const sqlite = new Database(":memory:");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  sqlite.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      color TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE api_keys (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      friendly_name TEXT NOT NULL,
      project_id TEXT REFERENCES projects(id),
      environment TEXT NOT NULL DEFAULT 'production',
      encrypted_key TEXT NOT NULL,
      masked_key TEXT NOT NULL,
      base_url TEXT,
      status TEXT NOT NULL DEFAULT 'not_tested',
      free_model_count INTEGER DEFAULT 0,
      paid_model_count INTEGER DEFAULT 0,
      last_tested_at TEXT,
      last_successful_test_at TEXT,
      quota_remaining INTEGER,
      quota_reset_at TEXT,
      requests_remaining INTEGER,
      total_requests INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE provider_models (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      model_id TEXT NOT NULL,
      model_name TEXT NOT NULL,
      is_free INTEGER DEFAULT 0,
      input_price REAL,
      output_price REAL,
      context_length INTEGER,
      supports_text INTEGER,
      supports_vision INTEGER,
      supports_tools INTEGER,
      supports_embeddings INTEGER,
      supports_image_generation INTEGER,
      supports_structured_output INTEGER,
      available INTEGER DEFAULT 1,
      last_checked_at TEXT
    );

    CREATE TABLE api_tests (
      id TEXT PRIMARY KEY,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      test_type TEXT NOT NULL,
      model TEXT,
      status TEXT NOT NULL,
      message TEXT,
      response_time_ms INTEGER,
      models_accessible INTEGER,
      free_models INTEGER,
      paid_models INTEGER,
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE usage_records (
      id TEXT PRIMARY KEY,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      is_free INTEGER DEFAULT 0,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      response_time_ms INTEGER,
      status TEXT NOT NULL,
      error_message TEXT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE quota_snapshots (
      id TEXT PRIMARY KEY,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      quota_remaining INTEGER,
      quota_reset_at TEXT,
      daily_limit INTEGER,
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  return sqlite;
}

function seedLegacyData(sqlite: Database.Database) {
  sqlite.exec(`
    INSERT INTO api_keys (id, provider_id, friendly_name, encrypted_key, masked_key, status)
    VALUES ('key-1', 'openrouter', 'Legacy Key', 'enc:legacy', 'enc••••acy', 'not_tested');
  `);

  const insertModel = sqlite.prepare(`
    INSERT INTO provider_models
      (id, provider_id, api_key_id, model_id, model_name, is_free, input_price, output_price, last_checked_at)
    VALUES (?, 'openrouter', 'key-1', ?, ?, ?, ?, ?, ?)
  `);
  insertModel.run("m-free", "llama-3-8b:free", "Llama 3 8B Free", 1, null, null, "2026-01-01T10:00:00Z");
  insertModel.run("m-paid", "gpt-4o", "GPT-4o", 0, 2.5, 10, "2026-01-01T10:00:00Z");
  insertModel.run("m-unknown", "mystery", "Mystery", 0, null, null, "2026-01-01T10:00:00Z");

  sqlite.exec(`
    INSERT INTO api_tests (id, api_key_id, provider_id, test_type, model, status)
    VALUES ('t-1', 'key-1', 'openrouter', 'auth', NULL, 'pass');

    INSERT INTO usage_records (id, api_key_id, provider_id, model_id, is_free, input_tokens, output_tokens, total_tokens, status)
    VALUES ('u-1', 'key-1', 'openrouter', 'llama-3-8b:free', 1, 10, 5, 15, 'success'),
           ('u-2', 'key-1', 'openrouter', 'gpt-4o', 0, 20, 10, 30, 'success');

    INSERT INTO quota_snapshots (id, api_key_id, quota_remaining)
    VALUES ('q-1', 'key-1', 42);
  `);
}

function columns(sqlite: Database.Database, table: string): string[] {
  return (sqlite.prepare(`PRAGMA table_info("${table}")`).all() as any[]).map((c) => c.name);
}

describe("Production migration over a LEGACY database", () => {
  let sqlite: Database.Database;

  beforeEach(() => {
    sqlite = createLegacyDb();
    seedLegacyData(sqlite);
  });

  afterEach(() => {
    sqlite.close();
  });

  it("adds pricing_classification to provider_models and backfills from legacy columns", () => {
    migrateDatabase(sqlite);

    expect(columns(sqlite, "provider_models")).toContain("pricing_classification");

    const rows = sqlite.prepare("SELECT id, pricing_classification FROM provider_models ORDER BY id").all() as any[];
    expect(rows.find((r) => r.id === "m-free")!.pricing_classification).toBe("free");
    expect(rows.find((r) => r.id === "m-paid")!.pricing_classification).toBe("paid");
    expect(rows.find((r) => r.id === "m-unknown")!.pricing_classification).toBe("unknown");
  });

  it("keeps pricing_classification tri-state (free/paid/unknown all storable)", () => {
    migrateDatabase(sqlite);

    const insert = sqlite.prepare(
      "INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name, pricing_classification) VALUES (?, 'x', NULL, ?, ?, ?)"
    );
    insert.run("p-1", "model-p1", "P1", "free");
    insert.run("p-2", "model-p2", "P2", "paid");
    insert.run("p-3", "model-p3", "P3", "unknown");

    const rows = sqlite.prepare("SELECT id, pricing_classification FROM provider_models WHERE id LIKE 'p-%' ORDER BY id").all() as any[];
    expect(rows.map((r) => r.pricing_classification)).toEqual(["free", "paid", "unknown"]);
  });

  it("adds access_classification and availability_source columns", () => {
    migrateDatabase(sqlite);

    const cols = columns(sqlite, "provider_models");
    expect(cols).toContain("access_classification");
    expect(cols).toContain("availability_source");

    // New columns are nullable (unknown until verified).
    const upd = sqlite.prepare("UPDATE provider_models SET access_classification = NULL, availability_source = NULL WHERE id = 'm-free'");
    expect(() => upd.run()).not.toThrow();
  });

  it("capability columns accept NULL (tri-state: true/false/null)", () => {
    migrateDatabase(sqlite);

    const upd = sqlite.prepare(
      "UPDATE provider_models SET supports_text = NULL, supports_vision = NULL, supports_tools = NULL, supports_audio_input = NULL, supports_audio_output = NULL, supports_structured_output = NULL WHERE id = 'm-paid'"
    );
    expect(() => upd.run()).not.toThrow();

    const row = sqlite.prepare("SELECT * FROM provider_models WHERE id = 'm-paid'").get() as any;
    expect(row.supports_text).toBeNull();
    expect(row.supports_vision).toBeNull();
    expect(row.supports_audio_input).toBeNull();
  });

  it("adds endpoint_protocol and max_output_tokens columns", () => {
    migrateDatabase(sqlite);

    const cols = columns(sqlite, "provider_models");
    expect(cols).toContain("endpoint_protocol");
    expect(cols).toContain("max_output_tokens");
  });

  it("preserves all existing legacy records", () => {
    const beforeKeys = (sqlite.prepare("SELECT COUNT(*) c FROM api_keys").get() as any).c;
    const beforeModels = (sqlite.prepare("SELECT COUNT(*) c FROM provider_models").get() as any).c;
    const beforeTests = (sqlite.prepare("SELECT COUNT(*) c FROM api_tests").get() as any).c;
    const beforeUsage = (sqlite.prepare("SELECT COUNT(*) c FROM usage_records").get() as any).c;
    const beforeQuota = (sqlite.prepare("SELECT COUNT(*) c FROM quota_snapshots").get() as any).c;

    migrateDatabase(sqlite);

    expect((sqlite.prepare("SELECT COUNT(*) c FROM api_keys").get() as any).c).toBe(beforeKeys);
    expect((sqlite.prepare("SELECT COUNT(*) c FROM provider_models").get() as any).c).toBe(beforeModels);
    expect((sqlite.prepare("SELECT COUNT(*) c FROM api_tests").get() as any).c).toBe(beforeTests);
    expect((sqlite.prepare("SELECT COUNT(*) c FROM usage_records").get() as any).c).toBe(beforeUsage);
    expect((sqlite.prepare("SELECT COUNT(*) c FROM quota_snapshots").get() as any).c).toBe(beforeQuota);

    const key = sqlite.prepare("SELECT * FROM api_keys WHERE id = 'key-1'").get() as any;
    expect(key.friendly_name).toBe("Legacy Key");
    expect(key.encrypted_key).toBe("enc:legacy");

    const model = sqlite.prepare("SELECT * FROM provider_models WHERE id = 'm-paid'").get() as any;
    expect(model.input_price).toBe(2.5);
    expect(model.output_price).toBe(10);
    expect(model.model_name).toBe("GPT-4o");
  });

  it("backfills usage_records.pricing_classification from legacy is_free", () => {
    migrateDatabase(sqlite);

    const rows = sqlite.prepare("SELECT id, pricing_classification FROM usage_records ORDER BY id").all() as any[];
    expect(rows.find((r) => r.id === "u-1")!.pricing_classification).toBe("free");
    expect(rows.find((r) => r.id === "u-2")!.pricing_classification).toBe("unknown"); // is_free=0, no prices
    expect(columns(sqlite, "usage_records")).toContain("source");
  });

  it("adds api_tests token/cost columns and api_keys.unknown_model_count", () => {
    migrateDatabase(sqlite);

    const testCols = columns(sqlite, "api_tests");
    expect(testCols).toContain("input_tokens");
    expect(testCols).toContain("output_tokens");
    expect(testCols).toContain("total_tokens");
    expect(testCols).toContain("estimated_cost");

    expect(columns(sqlite, "api_keys")).toContain("unknown_model_count");

    const quotaCols = columns(sqlite, "quota_snapshots");
    expect(quotaCols).toContain("requests_limit");
    expect(quotaCols).toContain("replenishment_mode");
  });

  it("removes duplicate (api_key_id, model_id) rows, keeping the newest", () => {
    // Two duplicates of the same model under the same key, newer last_checked_at wins.
    sqlite.prepare(`
      INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name, is_free, last_checked_at)
      VALUES ('m-free-dup', 'openrouter', 'key-1', 'llama-3-8b:free', 'Llama 3 8B Free', 1, '2026-02-02T10:00:00Z')
    `).run();

    migrateDatabase(sqlite);

    const rows = sqlite.prepare(
      "SELECT id FROM provider_models WHERE api_key_id = 'key-1' AND model_id = 'llama-3-8b:free'"
    ).all() as any[];
    expect(rows.length).toBe(1);
    expect(rows[0].id).toBe("m-free-dup"); // newest last_checked_at kept
  });

  it("creates the unique (api_key_id, model_id) index and enforces it", () => {
    migrateDatabase(sqlite);

    const indexes = sqlite.prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'provider_models'"
    ).all() as any[];
    const uniqueIndex = indexes.find((idx) => idx.name === "unique_api_key_model");
    expect(uniqueIndex).toBeDefined();
    expect(uniqueIndex.sql).toContain("UNIQUE");

    expect(() => {
      sqlite.prepare(`
        INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name)
        VALUES ('m-free-dup2', 'openrouter', 'key-1', 'llama-3-8b:free', 'Dup')
      `).run();
    }).toThrow();
  });

  it("keeps current OpenRouter incomplete catalog prices unknown across startup migration", () => {
    migrateDatabase(sqlite);
    sqlite.prepare("INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name, pricing_classification, input_price, output_price, is_free, availability_source, access_classification) VALUES ('current-incomplete', 'openrouter', 'key-1', 'partial-price:free', 'Partial pricing', 'unknown', 2, NULL, 0, 'provider_catalog', 'listed_not_verified')").run();
    migrateDatabase(sqlite);
    expect(sqlite.prepare("SELECT pricing_classification, input_price, output_price, access_classification FROM provider_models WHERE id = 'current-incomplete'").get()).toEqual({ pricing_classification: 'unknown', input_price: 2, output_price: null, access_classification: 'listed_not_verified' });
    expect(sqlite.prepare("SELECT pricing_classification FROM provider_models WHERE id = 'm-free'").get()).toEqual({ pricing_classification: 'free' });
  });

  it("adds nullable provider evidence and preserves it across repeated migrations", () => {
    migrateDatabase(sqlite);
    for (const table of ['api_tests', 'usage_records']) {
      const info = sqlite.prepare('PRAGMA table_info(' + table + ')').all() as any[];
      expect(info.find(c => c.name === 'actual_model_id').notnull).toBe(0);
      expect(info.find(c => c.name === 'provider_reported_cost').notnull).toBe(0);
    }
    sqlite.prepare("INSERT INTO api_tests (id, provider_id, test_type, status, actual_model_id, provider_reported_cost) VALUES ('evidence', 'openrouter', 'generation', 'pass', 'actual/model', 0)").run();
    migrateDatabase(sqlite);
    expect(sqlite.prepare("SELECT actual_model_id, provider_reported_cost FROM api_tests WHERE id = 'evidence'").get()).toEqual({ actual_model_id: 'actual/model', provider_reported_cost: 0 });
  });

  it("is idempotent: a second migration run preserves data and schema", () => {
    migrateDatabase(sqlite);

    const snapshot = sqlite.prepare("SELECT id, model_name FROM provider_models ORDER BY id").all() as any[];

    migrateDatabase(sqlite); // second run must not throw or duplicate

    const after = sqlite.prepare("SELECT id, model_name FROM provider_models ORDER BY id").all() as any[];
    expect(after).toEqual(snapshot);
  });
});
