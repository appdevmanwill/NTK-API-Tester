import type Database from "better-sqlite3";

function hasColumn(sqlite: Database.Database, table: string, column: string): boolean {
  const info = sqlite.prepare(`PRAGMA table_info(${table})`).all() as any[];
  return info.some((col: any) => col.name === column);
}

function addColumnIfMissing(sqlite: Database.Database, table: string, column: string, definition: string) {
  if (!hasColumn(sqlite, table, column)) {
    console.log(`  Adding ${table}.${column}`);
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  } else {
    console.log(`  ${table}.${column} already exists`);
  }
}

export function migrateDatabase(sqlite: Database.Database): void {
  console.log("Running database migration...");

  console.log("Creating/verifying tables...");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      color TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      friendly_name TEXT NOT NULL,
      project_id TEXT REFERENCES projects(id),
      account_label TEXT,
      environment TEXT NOT NULL DEFAULT 'production',
      notes TEXT,
      tags TEXT DEFAULT '[]',
      encrypted_key TEXT NOT NULL,
      masked_key TEXT NOT NULL,
      base_url TEXT,
      status TEXT NOT NULL DEFAULT 'not_tested',
      free_model_count INTEGER DEFAULT 0,
      paid_model_count INTEGER DEFAULT 0,
      unknown_model_count INTEGER DEFAULT 0,
      last_tested_at TEXT,
      last_successful_test_at TEXT,
      quota_remaining INTEGER,
      quota_reset_at TEXT,
      requests_remaining INTEGER,
      total_requests INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS provider_models (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      model_id TEXT NOT NULL,
      model_name TEXT NOT NULL,
      pricing_classification TEXT NOT NULL DEFAULT 'unknown',
      is_free INTEGER DEFAULT 0,
      input_price REAL,
      output_price REAL,
      context_length INTEGER,
      max_output_tokens INTEGER,
      supports_text INTEGER,
      supports_vision INTEGER,
      supports_audio_input INTEGER,
      supports_audio_output INTEGER,
      supports_tools INTEGER,
      supports_embeddings INTEGER,
      supports_image_generation INTEGER,
      supports_structured_output INTEGER,
      endpoint_protocol TEXT,
      available INTEGER DEFAULT 1,
      last_checked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS api_tests (
      id TEXT PRIMARY KEY,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      project_id TEXT REFERENCES projects(id),
      test_type TEXT NOT NULL,
      model TEXT,
      status TEXT NOT NULL,
      status_label TEXT,
      message TEXT,
      technical_detail TEXT,
      response_time_ms INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      total_tokens INTEGER,
      estimated_cost REAL,
      models_accessible INTEGER,
      free_models INTEGER,
      paid_models INTEGER,
      unknown_models INTEGER,
      quota_remaining INTEGER,
      quota_reset_at TEXT,
      requests_remaining INTEGER,
      daily_limit INTEGER,
      rate_limit_headers TEXT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS usage_records (
      id TEXT PRIMARY KEY,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      project_id TEXT REFERENCES projects(id),
      provider_id TEXT NOT NULL,
      model_id TEXT NOT NULL,
      pricing_classification TEXT NOT NULL DEFAULT 'unknown',
      is_free INTEGER DEFAULT 0,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      estimated_cost REAL,
      response_time_ms INTEGER,
      status TEXT NOT NULL,
      error_message TEXT,
      source TEXT DEFAULT 'ntk_tester_observed',
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS provider_key_data (
      id TEXT PRIMARY KEY,
      api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quota_snapshots (
      id TEXT PRIMARY KEY,
      api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
      requests_remaining INTEGER,
      requests_limit INTEGER,
      tokens_remaining INTEGER,
      tokens_limit INTEGER,
      credits_remaining REAL,
      currency TEXT,
      request_reset_at TEXT,
      token_reset_at TEXT,
      retry_after_seconds INTEGER,
      replenishment_mode TEXT DEFAULT 'unknown',
      quota_remaining INTEGER,
      quota_reset_at TEXT,
      daily_limit INTEGER,
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id TEXT PRIMARY KEY DEFAULT 'default',
      health_check_enabled INTEGER DEFAULT 0,
      health_check_interval_minutes INTEGER DEFAULT 60,
      default_timeout_ms INTEGER DEFAULT 30000,
      max_concurrent_tests INTEGER DEFAULT 3,
      theme TEXT DEFAULT 'system',
      demo_mode INTEGER DEFAULT 0
    );
  `);

  console.log("Tables created/verified.");

  console.log("Checking for missing columns...");

  addColumnIfMissing(sqlite, "api_keys", "unknown_model_count", "INTEGER DEFAULT 0");

  addColumnIfMissing(sqlite, "provider_models", "pricing_classification", "TEXT NOT NULL DEFAULT 'unknown'");
  // SQLite ADD COLUMN DEFAULT only applies to new rows, so update existing rows
  sqlite.exec(`UPDATE provider_models SET pricing_classification = 'unknown' WHERE pricing_classification IS NULL`);
  addColumnIfMissing(sqlite, "provider_models", "max_output_tokens", "INTEGER");
  addColumnIfMissing(sqlite, "provider_models", "supports_audio_input", "INTEGER DEFAULT 0");
  addColumnIfMissing(sqlite, "provider_models", "supports_audio_output", "INTEGER DEFAULT 0");
  addColumnIfMissing(sqlite, "provider_models", "endpoint_protocol", "TEXT");

  addColumnIfMissing(sqlite, "provider_models", "access_classification", "TEXT");
  addColumnIfMissing(sqlite, "provider_models", "availability_source", "TEXT");

  addColumnIfMissing(sqlite, "api_tests", "input_tokens", "INTEGER");
  addColumnIfMissing(sqlite, "api_tests", "output_tokens", "INTEGER");
  addColumnIfMissing(sqlite, "api_tests", "total_tokens", "INTEGER");
  addColumnIfMissing(sqlite, "api_tests", "estimated_cost", "REAL");
  addColumnIfMissing(sqlite, "api_tests", "unknown_models", "INTEGER");

  addColumnIfMissing(sqlite, "usage_records", "pricing_classification", "TEXT NOT NULL DEFAULT 'unknown'");
  // SQLite ADD COLUMN DEFAULT only applies to new rows, so update existing rows
  sqlite.exec(`UPDATE usage_records SET pricing_classification = 'unknown' WHERE pricing_classification IS NULL`);
  addColumnIfMissing(sqlite, "usage_records", "source", "TEXT DEFAULT 'ntk_tester_observed'");

  addColumnIfMissing(sqlite, "quota_snapshots", "requests_limit", "INTEGER");
  addColumnIfMissing(sqlite, "quota_snapshots", "tokens_remaining", "INTEGER");
  addColumnIfMissing(sqlite, "quota_snapshots", "tokens_limit", "INTEGER");
  addColumnIfMissing(sqlite, "quota_snapshots", "credits_remaining", "REAL");
  addColumnIfMissing(sqlite, "quota_snapshots", "currency", "TEXT");
  addColumnIfMissing(sqlite, "quota_snapshots", "request_reset_at", "TEXT");
  addColumnIfMissing(sqlite, "quota_snapshots", "token_reset_at", "TEXT");
  addColumnIfMissing(sqlite, "quota_snapshots", "retry_after_seconds", "INTEGER");
  addColumnIfMissing(sqlite, "quota_snapshots", "replenishment_mode", "TEXT DEFAULT 'unknown'");

  // Nullable additive columns preserve old rows and unknown provider evidence.
  for (const table of ['api_tests', 'usage_records']) {
    addColumnIfMissing(sqlite, table, 'actual_model_id', 'TEXT');
    addColumnIfMissing(sqlite, table, 'provider_reported_cost', 'REAL');
  }

  console.log("Backfilling pricing_classification...");
  sqlite.exec(`
    UPDATE provider_models
    SET pricing_classification = CASE
      WHEN is_free = 1 THEN 'free'
      WHEN input_price IS NOT NULL AND input_price > 0 THEN 'paid'
      WHEN output_price IS NOT NULL AND output_price > 0 THEN 'paid'
      ELSE 'unknown'
    END
    WHERE pricing_classification = 'unknown' AND (is_free IS NOT NULL OR input_price IS NOT NULL OR output_price IS NOT NULL)
      -- Current OpenRouter catalog normalization requires BOTH token prices.
      -- Backfill legacy rows only; do not overwrite an authoritative unknown.
      AND (provider_id != 'openrouter' OR availability_source IS NULL)
  `);

  console.log("Backfilling usage_records pricing_classification...");
  sqlite.exec(`
    UPDATE usage_records
    SET pricing_classification = CASE
      WHEN is_free = 1 THEN 'free'
      ELSE 'unknown'
    END
    WHERE pricing_classification = 'unknown'
  `);

  console.log("Creating unique index on provider_models(api_key_id, model_id)...");
  // First, deduplicate existing rows - keep the newest (by last_checked_at or rowid)
  sqlite.exec(`
    DELETE FROM provider_models
    WHERE id NOT IN (
      SELECT id FROM (
        SELECT id, ROW_NUMBER() OVER (
          PARTITION BY api_key_id, model_id
          ORDER BY last_checked_at DESC, id DESC
        ) as rn
        FROM provider_models
        WHERE api_key_id IS NOT NULL
      )
      WHERE rn = 1
    )
  `);
  
  // Create the unique index - FAIL LOUDLY if it cannot be created
  sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS unique_api_key_model
    ON provider_models(api_key_id, model_id)
  `);
  console.log("  Unique index created successfully");

  console.log("Migration complete!");
}
