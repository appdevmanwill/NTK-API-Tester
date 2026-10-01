import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { createTestDb } from "../helpers/test-db";

describe("Fresh database schema validation (production migration)", () => {
  function getTableNames(sqlite: Database.Database): string[] {
    const rows = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[];
    return rows.map((r) => r.name);
  }

  function getTableColumns(sqlite: Database.Database, tableName: string): string[] {
    const rows = sqlite.prepare(`PRAGMA table_info("${tableName}")`).all() as { name: string }[];
    return rows.map((r) => r.name);
  }

  it("creates all required tables", () => {
    const { sqlite } = createTestDb();

    const tables = getTableNames(sqlite);
    expect(tables).toContain("projects");
    expect(tables).toContain("api_keys");
    expect(tables).toContain("provider_models");
    expect(tables).toContain("api_tests");
    expect(tables).toContain("usage_records");
    expect(tables).toContain("quota_snapshots");
    expect(tables).toContain("app_settings");
    expect(tables).toContain("provider_key_data");
    expect(tables.length).toBe(8);
    sqlite.close();
  });

  it("projects table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "projects");
    expect(cols).toContain("id");
    expect(cols).toContain("name");
    expect(cols).toContain("description");
    expect(cols).toContain("color");
    expect(cols).toContain("created_at");
    expect(cols).toContain("updated_at");
    sqlite.close();
  });

  it("api_keys table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "api_keys");
    expect(cols).toContain("id");
    expect(cols).toContain("provider_id");
    expect(cols).toContain("friendly_name");
    expect(cols).toContain("encrypted_key");
    expect(cols).toContain("masked_key");
    expect(cols).toContain("status");
    expect(cols).toContain("free_model_count");
    expect(cols).toContain("paid_model_count");
    expect(cols).toContain("unknown_model_count");
    expect(cols.length).toBe(23);
    sqlite.close();
  });

  it("provider_models table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "provider_models");
    expect(cols).toContain("pricing_classification");
    expect(cols).toContain("is_free");
    expect(cols).toContain("input_price");
    expect(cols).toContain("output_price");
    expect(cols).toContain("access_classification");
    expect(cols).toContain("availability_source");
    expect(cols.length).toBe(24);
    sqlite.close();
  });

  it("api_tests table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "api_tests");
    expect(cols).toContain("id");
    expect(cols).toContain("api_key_id");
    expect(cols).toContain("test_type");
    expect(cols).toContain("status");
    expect(cols).toContain("response_time_ms");
    expect(cols).toContain("timestamp");
    expect(cols).toContain("actual_model_id");
    expect(cols).toContain("provider_reported_cost");
    expect(cols.length).toBe(27);
    sqlite.close();
  });

  it("usage_records table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "usage_records");
    expect(cols).toContain("pricing_classification");
    expect(cols).toContain("is_free");
    expect(cols).toContain("source");
    expect(cols).toContain("actual_model_id");
    expect(cols).toContain("provider_reported_cost");
    expect(cols.length).toBe(18);
    sqlite.close();
  });

  it("quota_snapshots table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "quota_snapshots");
    expect(cols).toContain("requests_remaining");
    expect(cols).toContain("requests_limit");
    expect(cols).toContain("tokens_remaining");
    expect(cols).toContain("tokens_limit");
    expect(cols).toContain("retry_after_seconds");
    expect(cols).toContain("replenishment_mode");
    expect(cols.length).toBe(16);
    sqlite.close();
  });

  it("app_settings table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "app_settings");
    expect(cols).toContain("id");
    expect(cols).toContain("health_check_enabled");
    expect(cols).toContain("health_check_interval_minutes");
    expect(cols).toContain("default_timeout_ms");
    expect(cols).toContain("max_concurrent_tests");
    expect(cols).toContain("theme");
    expect(cols).toContain("demo_mode");
    expect(cols.length).toBe(7);
    sqlite.close();
  });

  it("provider_key_data table has correct columns", () => {
    const { sqlite } = createTestDb();
    const cols = getTableColumns(sqlite, "provider_key_data");
    expect(cols).toContain("id");
    expect(cols).toContain("api_key_id");
    expect(cols).toContain("provider_id");
    expect(cols).toContain("data_json");
    expect(cols).toContain("fetched_at");
    expect(cols.length).toBe(5);
    sqlite.close();
  });

  it("unique index exists on provider_models(api_key_id, model_id)", () => {
    const { sqlite } = createTestDb();

    const indexes = sqlite
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='provider_models'")
      .all() as { name: string; sql: string }[];

    const uniqueIndex = indexes.find((idx) => idx.name === "unique_api_key_model");
    expect(uniqueIndex).toBeDefined();
    expect(uniqueIndex!.sql).toContain("UNIQUE");
    expect(uniqueIndex!.sql).toContain("api_key_id");
    expect(uniqueIndex!.sql).toContain("model_id");

    // Verify it actually enforces uniqueness - first insert a valid api_key
    sqlite.exec(`
      INSERT INTO api_keys (id, provider_id, friendly_name, encrypted_key, masked_key, status, environment, created_at, updated_at)
      VALUES ('key-1', 'openai', 'Test Key', 'enc:test', 'masked:test', 'not_tested', 'testing', datetime('now'), datetime('now'))
    `);

    // First insert should succeed
    sqlite.exec(`
      INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name, pricing_classification)
      VALUES ('test-1', 'openai', 'key-1', 'gpt-4', 'GPT-4', 'paid')
    `);

    // Second insert with same api_key_id and model_id should fail
    expect(() => {
      sqlite.exec(`
        INSERT INTO provider_models (id, provider_id, api_key_id, model_id, model_name, pricing_classification)
        VALUES ('test-2', 'openai', 'key-1', 'gpt-4', 'GPT-4', 'paid')
      `);
    }).toThrow();

    sqlite.close();
  });
});