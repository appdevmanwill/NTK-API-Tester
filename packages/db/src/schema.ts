import { sqliteTable, text, integer, real, unique } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// Projects table
export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  color: text("color"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
});

// API Keys table - stores encrypted keys
export const apiKeys = sqliteTable("api_keys", {
  id: text("id").primaryKey(),
  providerId: text("provider_id").notNull(),
  friendlyName: text("friendly_name").notNull(),
  projectId: text("project_id").references(() => projects.id),
  accountLabel: text("account_label"),
  environment: text("environment").notNull().default("production"),
  notes: text("notes"),
  tags: text("tags").default("[]"),
  encryptedKey: text("encrypted_key").notNull(),
  maskedKey: text("masked_key").notNull(),
  baseUrl: text("base_url"),
  status: text("status").notNull().default("not_tested"),
  freeModelCount: integer("free_model_count").default(0),
  paidModelCount: integer("paid_model_count").default(0),
  unknownModelCount: integer("unknown_model_count").default(0),
  lastTestedAt: text("last_tested_at"),
  lastSuccessfulTestAt: text("last_successful_test_at"),
  quotaRemaining: integer("quota_remaining"),
  quotaResetAt: text("quota_reset_at"),
  requestsRemaining: integer("requests_remaining"),
  totalRequests: integer("total_requests").default(0),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
});

// Provider Models table
export const providerModels = sqliteTable("provider_models", {
  id: text("id").primaryKey(),
  providerId: text("provider_id").notNull(),
  apiKeyId: text("api_key_id").references(() => apiKeys.id, { onDelete: "cascade" }),
  modelId: text("model_id").notNull(),
  modelName: text("model_name").notNull(),
  // Authoritative tri-state pricing classification
  pricingClassification: text("pricing_classification").notNull().default("unknown"),
  // Legacy boolean kept for migration compatibility - app uses pricingClassification
  isFree: integer("is_free", { mode: "boolean" }).default(false),
  inputPrice: real("input_price"),
  outputPrice: real("output_price"),
  contextLength: integer("context_length"),
  maxOutputTokens: integer("max_output_tokens"),
  supportsText: integer("supports_text", { mode: "boolean" }),
  supportsVision: integer("supports_vision", { mode: "boolean" }),
  supportsAudioInput: integer("supports_audio_input", { mode: "boolean" }),
  supportsAudioOutput: integer("supports_audio_output", { mode: "boolean" }),
  supportsTools: integer("supports_tools", { mode: "boolean" }),
  supportsEmbeddings: integer("supports_embeddings", { mode: "boolean" }),
  supportsImageGeneration: integer("supports_image_generation", { mode: "boolean" }),
  supportsStructuredOutput: integer("supports_structured_output", { mode: "boolean" }),
  endpointProtocol: text("endpoint_protocol"),
  available: integer("available", { mode: "boolean" }).default(true),
  lastCheckedAt: text("last_checked_at"),
  accessClassification: text("access_classification"),
  availabilitySource: text("availability_source"),
}, (table) => ({
  uniqueApiKeyModel: unique("unique_api_key_model").on(table.apiKeyId, table.modelId),
}));

// API Tests table - stores test results
export const apiTests = sqliteTable("api_tests", {
  id: text("id").primaryKey(),
  apiKeyId: text("api_key_id").references(() => apiKeys.id, { onDelete: "cascade" }),
  providerId: text("provider_id").notNull(),
  projectId: text("project_id").references(() => projects.id),
  testType: text("test_type").notNull(),
  model: text("model"),
  status: text("status").notNull(),
  statusLabel: text("status_label"),
  message: text("message"),
  technicalDetail: text("technical_detail"),
  responseTimeMs: integer("response_time_ms"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  totalTokens: integer("total_tokens"),
  estimatedCost: real("estimated_cost"),
  actualModelId: text("actual_model_id"),
  providerReportedCost: real("provider_reported_cost"),
  modelsAccessible: integer("models_accessible"),
  freeModels: integer("free_models"),
  paidModels: integer("paid_models"),
  unknownModels: integer("unknown_models"),
  quotaRemaining: integer("quota_remaining"),
  quotaResetAt: text("quota_reset_at"),
  requestsRemaining: integer("requests_remaining"),
  dailyLimit: integer("daily_limit"),
  rateLimitHeaders: text("rate_limit_headers"),
  timestamp: text("timestamp").notNull().default(sql`(datetime('now'))`),
});

// Usage Records table
export const usageRecords = sqliteTable("usage_records", {
  id: text("id").primaryKey(),
  apiKeyId: text("api_key_id").references(() => apiKeys.id, { onDelete: "cascade" }),
  projectId: text("project_id").references(() => projects.id),
  providerId: text("provider_id").notNull(),
  modelId: text("model_id").notNull(),
  pricingClassification: text("pricing_classification").notNull().default("unknown"),
  // Legacy kept for migration
  isFree: integer("is_free", { mode: "boolean" }).default(false),
  inputTokens: integer("input_tokens").default(0),
  outputTokens: integer("output_tokens").default(0),
  totalTokens: integer("total_tokens").default(0),
  estimatedCost: real("estimated_cost"),
  actualModelId: text("actual_model_id"),
  providerReportedCost: real("provider_reported_cost"),
  responseTimeMs: integer("response_time_ms"),
  status: text("status").notNull(),
  errorMessage: text("error_message"),
  source: text("source").default("ntk_tester_observed"),
  timestamp: text("timestamp").notNull().default(sql`(datetime('now'))`),
});

// Provider-reported key/account metadata, kept separate from NTK usage records.
export const providerKeyData = sqliteTable("provider_key_data", {
  id: text("id").primaryKey(),
  apiKeyId: text("api_key_id").notNull().references(() => apiKeys.id, { onDelete: "cascade" }),
  providerId: text("provider_id").notNull(),
  dataJson: text("data_json").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

// Quota Snapshots table
export const quotaSnapshots = sqliteTable("quota_snapshots", {
  id: text("id").primaryKey(),
  apiKeyId: text("api_key_id").references(() => apiKeys.id, { onDelete: "cascade" }),
  requestsRemaining: integer("requests_remaining"),
  requestsLimit: integer("requests_limit"),
  tokensRemaining: integer("tokens_remaining"),
  tokensLimit: integer("tokens_limit"),
  creditsRemaining: real("credits_remaining"),
  currency: text("currency"),
  requestResetAt: text("request_reset_at"),
  tokenResetAt: text("token_reset_at"),
  retryAfterSeconds: integer("retry_after_seconds"),
  replenishmentMode: text("replenishment_mode").default("unknown"),
  // Legacy columns kept for migration
  quotaRemaining: integer("quota_remaining"),
  quotaResetAt: text("quota_reset_at"),
  dailyLimit: integer("daily_limit"),
  timestamp: text("timestamp").notNull().default(sql`(datetime('now'))`),
});

// Application Settings table
export const appSettings = sqliteTable("app_settings", {
  id: text("id").primaryKey().default("default"),
  healthCheckEnabled: integer("health_check_enabled", { mode: "boolean" }).default(false),
  healthCheckIntervalMinutes: integer("health_check_interval_minutes").default(60),
  defaultTimeoutMs: integer("default_timeout_ms").default(30000),
  maxConcurrentTests: integer("max_concurrent_tests").default(3),
  theme: text("theme").default("system"),
  demoMode: integer("demo_mode", { mode: "boolean" }).default(false),
});
