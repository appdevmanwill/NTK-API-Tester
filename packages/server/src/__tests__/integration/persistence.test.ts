/**
 * REAL SQLite persistence integration suite.
 *
 * - Actual Express application + production route handlers
 * - Actual Drizzle ORM over a temporary in-memory better-sqlite3 database,
 *   created through the PRODUCTION connection module (which itself runs the
 *   production migrateDatabase()) — @ntk/db is NOT mocked.
 * - Only EXTERNAL AI-provider behavior is mocked (adapter-factory).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";

// Mock ONLY the adapter factory (external AI providers).
vi.mock("../../providers/adapter-factory.js", () => ({
  createAdapter: vi.fn(),
}));

import { db, apiKeys, providerModels, apiTests, quotaSnapshots, usageRecords, eq, and } from "@ntk/db";
import { createAdapter } from "../../providers/adapter-factory.js";
import { keysRouter } from "../../routes/keys.js";
import { modelsRouter } from "../../routes/models.js";
import type { NormalizedModel } from "@ntk/shared";

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use("/api/keys", keysRouter);
app.use("/api/models", modelsRouter);

const mockCreateAdapter = vi.mocked(createAdapter);

function makeModel(overrides: Partial<NormalizedModel> & { modelId: string }): NormalizedModel {
  return {
    id: overrides.modelId,
    providerId: "openai",
    apiKeyId: "",
    modelName: overrides.modelId,
    pricingClassification: "paid",
    inputPricePerMillionTokens: null,
    outputPricePerMillionTokens: null,
    requestPrice: null,
    contextLength: 4096,
    maxOutputTokens: 2048,
    supportsText: true,
    supportsVision: false,
    supportsAudioInput: false,
    supportsAudioOutput: false,
    supportsTools: false,
    supportsEmbeddings: false,
    supportsImageGeneration: false,
    supportsStructuredOutput: false,
    endpointProtocol: "chat_completions",
    available: true,
    lastCheckedAt: new Date().toISOString(),
    accessClassification: "listed_not_verified",
    availabilitySource: "provider_catalog",
    ...overrides,
  };
}

/** A paid model with documented per-million pricing. */
const paidModel = (modelId: string, input = 2.5, output = 10) =>
  makeModel({
    modelId,
    modelName: `Model ${modelId}`,
    pricingClassification: "paid",
    inputPricePerMillionTokens: input,
    outputPricePerMillionTokens: output,
  });

const freeModel = (modelId: string) =>
  makeModel({
    modelId,
    modelName: `Free ${modelId}`,
    pricingClassification: "free",
    inputPricePerMillionTokens: 0,
    outputPricePerMillionTokens: 0,
  });

let mockAdapter: {
  testAuthentication: ReturnType<typeof vi.fn>;
  listModels: ReturnType<typeof vi.fn>;
  testModel: ReturnType<typeof vi.fn>;
  getQuota: ReturnType<typeof vi.fn>;
  getKeyData: ReturnType<typeof vi.fn>;
  normalizeError: ReturnType<typeof vi.fn>;
};

function installMockAdapter(overrides: Partial<typeof mockAdapter> = {}) {
  mockAdapter = {
    testAuthentication: vi.fn().mockResolvedValue({ ok: true }),
    listModels: vi.fn().mockResolvedValue({ models: [paidModel("model-a"), freeModel("model-free")], error: undefined }),
    testModel: vi.fn().mockResolvedValue({
      ok: true,
      response: "Hello!",
      responseTimeMs: 100,
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      error: null,
    }),
    getQuota: vi.fn().mockResolvedValue({
      requestsRemaining: 1000,
      requestsLimit: 2000,
      tokensRemaining: 50000,
      tokensLimit: 100000,
      creditsRemaining: null,
      currency: "USD",
      requestResetAt: new Date(Date.now() + 3600_000).toISOString(),
      tokenResetAt: null,
      retryAfterSeconds: null,
      replenishmentMode: "fixed_reset",
    }),
    getKeyData: vi.fn().mockResolvedValue(null),
    normalizeError: vi.fn().mockReturnValue({ code: "unknown", message: "provider request failed", retryable: false }),
    ...overrides,
  };
  mockCreateAdapter.mockReturnValue(mockAdapter as any);
}

async function createKeyThroughApi(providerId = "openai"): Promise<string> {
  const res = await request(app)
    .post("/api/keys")
    .send({ providerId, friendlyName: "Integration Key", apiKey: "sk-integration-test-key-1234567890" });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

function resetTables() {
  db.delete(apiTests).run();
  db.delete(usageRecords).run();
  db.delete(quotaSnapshots).run();
  db.delete(providerModels).run();
  db.delete(apiKeys).run();
}

describe("REAL SQLite persistence (Express + Drizzle + production migration, no @ntk/db mock)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetTables();
    installMockAdapter();
  });

  describe("API key lifecycle", () => {
    it("1. creates an API key through the real route and never leaks the encrypted key", async () => {
      const res = await request(app)
        .post("/api/keys")
        .send({ providerId: "openai", friendlyName: "Created", apiKey: "sk-created-key-abcd1234efgh5678" });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeTruthy();
      expect(res.body.maskedKey).toBeTruthy();
      expect(res.body.encryptedKey).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain("sk-created-key-abcd1234efgh5678");

      const row = db.select().from(apiKeys).where(eq(apiKeys.id, res.body.id)).get();
      expect(row).toBeDefined();
      expect(row!.encryptedKey).not.toBe("sk-created-key-abcd1234efgh5678"); // encrypted at rest
      expect(row!.status).toBe("not_tested");
    });

    it("2. lightweight API-key test persists models but never generates", async () => {
      const keyId = await createKeyThroughApi();

      const res = await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });
      expect(res.status).toBe(200);
      expect(res.body.auth.ok).toBe(true);
      expect(res.body.persisted.modelsPersisted).toBe(true);
      expect(res.body.persisted.usagePersisted).toBe(false);

      expect(mockAdapter.testModel).not.toHaveBeenCalled();

      const models = db.select().from(providerModels).where(eq(providerModels.apiKeyId, keyId)).all();
      expect(models.length).toBe(2);
    });

    it("3. full API-key test runs a generation and persists observed usage and history", async () => {
      const keyId = await createKeyThroughApi();

      const res = await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "full" });
      expect(res.status).toBe(200);
      expect(res.body.auth.ok).toBe(true);
      expect(mockAdapter.testModel).toHaveBeenCalledTimes(1);

      // Full mode prefers a free model when one exists.
      const freeFirst = db.select().from(providerModels)
        .where(and(eq(providerModels.apiKeyId, keyId), eq(providerModels.modelId, "model-free"))).get();
      expect(freeFirst).toBeDefined();
      expect(mockAdapter.testModel).toHaveBeenCalledWith("model-free", expect.any(String), expect.any(Number));

      const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
      expect(usage.length).toBe(1);
      expect(usage[0].status).toBe("success");
      expect(usage[0].source).toBe("ntk_tester_observed");
      expect(usage[0].inputTokens).toBe(10);
      expect(usage[0].outputTokens).toBe(5);

      const history = db.select().from(apiTests).where(eq(apiTests.apiKeyId, keyId)).all();
      expect(history.length).toBeGreaterThanOrEqual(2); // generation + auth
      expect(history.some((t) => t.testType === "generation")).toBe(true);
      expect(history.some((t) => t.testType === "auth")).toBe(true);
    });

    it("4. a successful canonical test marks the key operational", async () => {
      const keyId = await createKeyThroughApi();

      const res = await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("operational");

      const row = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
      expect(row!.status).toBe("operational");
      expect(row!.lastSuccessfulTestAt).not.toBeNull();
    });

    it("5. discovered models persist in SQLite with pricing classifications", async () => {
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });

      const models = db.select().from(providerModels).where(eq(providerModels.apiKeyId, keyId)).all();
      expect(models.length).toBe(2);
      expect(models.find((m) => m.pricingClassification === "paid")).toBeDefined();
      expect(models.find((m) => m.pricingClassification === "free")).toBeDefined();

      const key = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
      expect(key!.freeModelCount).toBe(1);
      expect(key!.paidModelCount).toBe(1);
    });

    it("6. quota snapshot persists", async () => {
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });

      const snapshots = db.select().from(quotaSnapshots).where(eq(quotaSnapshots.apiKeyId, keyId)).all();
      expect(snapshots.length).toBe(1);
      expect(snapshots[0].requestsRemaining).toBe(1000);
      expect(snapshots[0].requestsLimit).toBe(2000);

      const key = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
      expect(key!.quotaRemaining).toBe(1000);
    });

    it("7. API test history persists (auth entries)", async () => {
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });

      const history = db.select().from(apiTests).where(eq(apiTests.apiKeyId, keyId)).all();
      expect(history.length).toBeGreaterThanOrEqual(1);
      const auth = history.find((t) => t.testType === "auth");
      expect(auth).toBeDefined();
      expect(auth!.status).toBe("pass");
    });

    it("8. observed usage persists after generation (full mode)", async () => {
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "full" });

      const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
      expect(usage.length).toBe(1);
      expect(usage[0].modelId).toBe("model-free"); // free model preferred
      expect(usage[0].totalTokens).toBe(15);
    });

    it("9. estimated cost persists when pricing is known (and is null when unknown)", async () => {
      // Key whose models all have documented per-million pricing.
      installMockAdapter({
        listModels: vi.fn().mockResolvedValue({ models: [paidModel("priced-model", 2.5, 10)], error: undefined }),
      });
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "full" });

      const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
      expect(usage.length).toBe(1);
      // (2.5 * 10 / 1e6) + (10 * 5 / 1e6) = 0.000075
      expect(usage[0].estimatedCost).toBeCloseTo(0.000075, 9);

      // Unknown pricing => null, never a fabricated number.
      installMockAdapter({
        listModels: vi.fn().mockResolvedValue({ models: [makeModel({ modelId: "mystery", pricingClassification: "unknown" })], error: undefined }),
      });
      const keyId2 = await createKeyThroughApi("groq");
      await request(app).post(`/api/keys/${keyId2}/test`).send({ mode: "full" });

      const usage2 = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId2)).all();
      expect(usage2.length).toBe(1);
      expect(usage2[0].estimatedCost).toBeNull();
    });

    it("10. repeated API-key testing creates no duplicate models", async () => {
      const keyId = await createKeyThroughApi();

      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "full" });

      const models = db.select().from(providerModels).where(eq(providerModels.apiKeyId, keyId)).all();
      expect(models.length).toBe(2);
    });

    it("13. Test All lightweight explicitly does NOT invoke generation", async () => {
      const keyId1 = await createKeyThroughApi();
      const keyId2 = await createKeyThroughApi("groq");

      const res = await request(app).post("/api/keys/test-all").send({ mode: "lightweight" });
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(2);
      expect(mockAdapter.testModel).not.toHaveBeenCalled();

      // No usage records for either key.
      const usage = db.select().from(usageRecords).all();
      expect(usage.filter((u) => u.apiKeyId === keyId1 || u.apiKeyId === keyId2)).toHaveLength(0);
    });

    it("14. PATCH updates key metadata through the real route", async () => {
      const keyId = await createKeyThroughApi();

      const res = await request(app)
        .patch(`/api/keys/${keyId}`)
        .send({ friendlyName: "Renamed Key", notes: "updated by integration test", environment: "testing" });

      expect(res.status).toBe(200);
      expect(res.body.friendlyName).toBe("Renamed Key");
      expect(res.body.environment).toBe("testing");
      expect(res.body.encryptedKey).toBeUndefined();

      const row = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
      expect(row!.friendlyName).toBe("Renamed Key");
      expect(row!.notes).toBe("updated by integration test");
    });
  });

  describe("Test Model endpoint", () => {
    it("11. POST /api/models/key/:keyId/test/:modelId persists usage and history", async () => {
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });

      const res = await request(app).post(`/api/models/key/${keyId}/test/model-a`).send({ prompt: "hi" });
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.observedUsagePersisted).toBe(true);
      expect(res.body.testHistoryPersisted).toBe(true);
      // (2.5 * 10 / 1e6) + (10 * 5 / 1e6)
      expect(res.body.estimatedCost).toBeCloseTo(0.000075, 9);

      const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
      expect(usage.length).toBe(1);
      expect(usage[0].modelId).toBe("model-a");
      expect(usage[0].estimatedCost).toBeCloseTo(0.000075, 9);

      const history = db.select().from(apiTests)
        .where(and(eq(apiTests.apiKeyId, keyId), eq(apiTests.testType, "generation"))).all();
      expect(history.length).toBe(1);
      expect(history[0].model).toBe("model-a");
      expect(history[0].estimatedCost).toBeCloseTo(0.000075, 9);

      // Successful generation upgrades the model's access classification.
      const model = db.select().from(providerModels)
        .where(and(eq(providerModels.apiKeyId, keyId), eq(providerModels.modelId, "model-a"))).get();
      expect(model!.accessClassification).toBe("verified_generation");
      expect(model!.availabilitySource).toBe("verified_generation");
    });
  });

  describe("Model inventory transaction safety", () => {
    it("V12: Full Test persists quota returned only by generation with separate windows", async () => {
      const generationQuota = {
        requestsRemaining: 999, requestsLimit: 1000, tokensRemaining: 7950, tokensLimit: 8000,
        requestResetAt: "2026-09-30T12:00:00.000Z", tokenResetAt: "2026-09-30T11:00:07.660Z",
        creditsRemaining: null, currency: null, retryAfterSeconds: null,
        replenishmentMode: "mixed", limitResetCadence: null, limitResetAt: null,
      };
      installMockAdapter({ getQuota: vi.fn().mockResolvedValue(null),
        testModel: vi.fn().mockResolvedValue({ ok: true, response: "NTK LIVE OK", responseTimeMs: 80,
          inputTokens: 10, outputTokens: 5, totalTokens: 15, quota: generationQuota }) });
      const keyId = await createKeyThroughApi("groq");
      const res = await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "full" });
      expect(res.body.quota).toEqual(generationQuota);
      expect(res.body.modelsTested[0].quota).toEqual(generationQuota);
      expect(res.body.persisted.quotaPersisted).toBe(true);
      expect(mockAdapter.testModel).toHaveBeenCalledTimes(1);
      expect(mockAdapter.testModel).toHaveBeenCalledWith("model-free", "Reply with exactly: NTK LIVE OK", 128);
      const quota = db.select().from(quotaSnapshots).where(eq(quotaSnapshots.apiKeyId, keyId)).all();
      expect(quota).toHaveLength(1);
      expect(quota[0]).toMatchObject({ requestsRemaining: 999, tokensRemaining: 7950,
        requestResetAt: generationQuota.requestResetAt, tokenResetAt: generationQuota.tokenResetAt });
      expect(db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all()).toHaveLength(1);
    });

    it("a failed model inventory persistence rolls back instead of destroying the inventory", async () => {
      const keyId = await createKeyThroughApi();
      await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });

      const before = db.select().from(providerModels).where(eq(providerModels.apiKeyId, keyId)).all();
      expect(before.length).toBe(2);

      // Second refresh returns a malformed model list (missing modelId on one
      // entry): the NOT NULL constraint aborts the transaction.
      installMockAdapter({
        listModels: vi.fn().mockResolvedValue({
          models: [paidModel("model-z"), { ...paidModel("broken"), modelId: undefined as unknown as string }],
          error: undefined,
        }),
      });

      const res = await request(app).post(`/api/keys/${keyId}/test`).send({ mode: "lightweight" });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("unknown_error");
      expect(res.body.errors).toContain("Model inventory persistence failed");

      // The previously persisted inventory is intact.
      const after = db.select().from(providerModels).where(eq(providerModels.apiKeyId, keyId)).all();
      expect(after.length).toBe(2);
      expect(after.map((m) => m.modelId).sort()).toEqual(["model-a", "model-free"]);
    });
  });
});
