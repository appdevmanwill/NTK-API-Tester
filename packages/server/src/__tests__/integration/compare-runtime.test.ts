/**
 * REAL Compare runtime integration: actual Express route + actual Drizzle +
 * in-memory SQLite through the production connection module (which runs the
 * production migrateDatabase). @ntk/db is NOT mocked — only the external
 * AI-provider adapter is.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";

vi.mock("../../providers/adapter-factory.js", () => ({
  createAdapter: vi.fn(),
}));

import { db, apiKeys, providerModels, apiTests, usageRecords, eq, and } from "@ntk/db";
import { createAdapter } from "../../providers/adapter-factory.js";
import { keysRouter } from "../../routes/keys.js";
import { compareRouter } from "../../routes/compare.js";
import type { NormalizedModel } from "@ntk/shared";

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use("/api/keys", keysRouter);
app.use("/api/compare", compareRouter);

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

const PRICED_PAID = makeModel({
  modelId: "gpt-priced",
  modelName: "GPT Priced",
  pricingClassification: "paid",
  inputPricePerMillionTokens: 3,
  outputPricePerMillionTokens: 15,
});

const FREE = makeModel({
  modelId: "free-tier-model",
  modelName: "Free Tier Model",
  pricingClassification: "free",
  inputPricePerMillionTokens: 0,
  outputPricePerMillionTokens: 0,
});

const UNKNOWN_PRICED = makeModel({
  modelId: "mystery-model",
  modelName: "Mystery Model",
  pricingClassification: "unknown",
});

function installMockAdapter(models: NormalizedModel[]) {
  const adapter = {
    testAuthentication: vi.fn().mockResolvedValue({ ok: true }),
    listModels: vi.fn().mockResolvedValue({ models, error: undefined }),
    testModel: vi.fn().mockResolvedValue({
      ok: true,
      response: "compare-response",
      responseTimeMs: 123,
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      error: null,
    }),
    getQuota: vi.fn().mockResolvedValue(null),
    normalizeError: vi.fn().mockReturnValue({ code: "unknown", message: "provider request failed", retryable: false }),
  };
  mockCreateAdapter.mockReturnValue(adapter as any);
  return adapter;
}

async function seedKey(providerId: string, models: NormalizedModel[]): Promise<string> {
  const adapter = installMockAdapter(models);
  const res = await request(app)
    .post("/api/keys")
    .send({ providerId, friendlyName: `Compare ${providerId}`, apiKey: "sk-compare-test-key-0987654321" });
  expect(res.status).toBe(201);
  const testRes = await request(app).post(`/api/keys/${res.body.id}/test`).send({ mode: "lightweight" });
  expect(testRes.status).toBe(200);
  expect(testRes.body.status).toBe("operational");
  return res.body.id as string;
}

function resetTables() {
  db.delete(apiTests).run();
  db.delete(usageRecords).run();
  db.delete(providerModels).run();
  db.delete(apiKeys).run();
}

describe("Compare route over real SQLite (production selection logic + persistence)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetTables();
  });

  it("selects the intended model with free_only and persists usage + compare history", async () => {
    const keyId = await seedKey("openai", [PRICED_PAID, FREE]);

    const res = await request(app)
      .post("/api/compare/run")
      .send({ keyIds: [keyId], prompt: "Say hi", modelPreference: "free_only" });

    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    const result = res.body[0];
    expect(result.ok).toBe(true);
    expect(result.modelId).toBe("free-tier-model"); // production strategy picked the free model
    expect(result.pricingClassification).toBe("free");

    const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
    expect(usage.length).toBe(1);
    expect(usage[0].modelId).toBe("free-tier-model");
    expect(usage[0].inputTokens).toBe(100);
    expect(usage[0].outputTokens).toBe(50);
    // Free model: 0 input + 0 output per million => cost 0, not null.
    expect(usage[0].estimatedCost).toBe(0);

    const history = db.select().from(apiTests)
      .where(and(eq(apiTests.apiKeyId, keyId), eq(apiTests.testType, "compare"))).all();
    expect(history.length).toBe(1);
    expect(history[0].model).toBe("free-tier-model");
    expect(history[0].status).toBe("pass");
  });

  it("paid_only selects the paid model and calculates estimated cost from persisted pricing", async () => {
    const keyId = await seedKey("openai", [PRICED_PAID, FREE]);

    const res = await request(app)
      .post("/api/compare/run")
      .send({ keyIds: [keyId], prompt: "Say hi", modelPreference: "paid_only" });

    expect(res.status).toBe(200);
    const result = res.body[0];
    expect(result.modelId).toBe("gpt-priced");
    // (3 * 100 / 1e6) + (15 * 50 / 1e6) = 0.0003 + 0.00075 = 0.00105
    expect(result.estimatedCost).toBeCloseTo(0.00105, 9);

    const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
    expect(usage[0].estimatedCost).toBeCloseTo(0.00105, 9);
  });

  it("explicit strategy selects the requested model", async () => {
    const keyId = await seedKey("openai", [PRICED_PAID, FREE]);

    const res = await request(app)
      .post("/api/compare/run")
      .send({ keyIds: [keyId], prompt: "Say hi", modelPreference: "explicit", explicitModelId: "gpt-priced" });

    expect(res.status).toBe(200);
    expect(res.body[0].modelId).toBe("gpt-priced");
  });

  it("handles unknown pricing safely (estimated cost null, run still succeeds)", async () => {
    const keyId = await seedKey("groq", [UNKNOWN_PRICED]);

    const res = await request(app)
      .post("/api/compare/run")
      .send({ keyIds: [keyId], prompt: "Say hi", modelPreference: "provider_default" });

    expect(res.status).toBe(200);
    expect(res.body[0].modelId).toBe("mystery-model");
    expect(res.body[0].estimatedCost).toBeNull();

    const usage = db.select().from(usageRecords).where(eq(usageRecords.apiKeyId, keyId)).all();
    expect(usage[0].estimatedCost).toBeNull();
  });

  it("compares multiple keys and sorts successful results by response time", async () => {
    const keyA = await seedKey("openai", [PRICED_PAID]);
    const keyB = await seedKey("groq", [FREE]);

    // keyB responds faster.
    mockCreateAdapter.mockImplementation((providerId: string) => {
      const slow = providerId === "openai";
      return {
        testAuthentication: vi.fn().mockResolvedValue({ ok: true }),
        listModels: vi.fn().mockResolvedValue({ models: [], error: undefined }),
        testModel: vi.fn().mockResolvedValue({
          ok: true,
          response: "ok",
          responseTimeMs: slow ? 500 : 50,
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          error: null,
        }),
        getQuota: vi.fn().mockResolvedValue(null),
        normalizeError: vi.fn().mockReturnValue({ code: "unknown", message: "failed", retryable: false }),
      } as any;
    });

    const res = await request(app)
      .post("/api/compare/run")
      .send({ keyIds: [keyA, keyB], prompt: "Say hi", modelPreference: "provider_default" });

    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);
    expect(res.body.every((r: any) => r.ok)).toBe(true);
    expect(res.body[0].keyId).toBe(keyB); // faster first
    expect(res.body[1].keyId).toBe(keyA);

    const usage = db.select().from(usageRecords).all();
    expect(usage.length).toBe(2);
  });

  it("returns per-key error rows without persisting usage when the key is missing", async () => {
    const res = await request(app)
      .post("/api/compare/run")
      .send({ keyIds: ["no-such-key"], prompt: "Say hi", modelPreference: "free_only" });

    expect(res.status).toBe(200);
    expect(res.body[0].ok).toBe(false);
    expect(res.body[0].error).toBe("Key not found");
    expect(db.select().from(usageRecords).all()).toHaveLength(0);
  });
});
