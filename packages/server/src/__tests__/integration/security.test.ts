/**
 * Security integration suite (V11).
 *
 * - REAL Express application via the production createApp() factory (no listener)
 * - REAL Drizzle + in-memory SQLite through the production connection module
 * - Only EXTERNAL AI-provider behavior is mocked (adapter-factory / node-fetch)
 *
 * Proves the live-readiness blockers are closed:
 * A. unapproved browser origin receives no CORS permission (403, no ACAO header)
 * B. allowed localhost origins receive CORS permission
 * C. fixed verified provider rejects/ignores a malicious baseUrl override
 * D. custom-openai accepts a valid trusted HTTPS base URL
 * E. custom-openai allows explicit loopback HTTP development URL
 * F. invalid URL schemes are rejected
 * G. custom-provider does NOT use OpenAICompatibleAdapter
 * H. catalog_only provider cannot receive credentials through a generic adapter
 * I. Anthropic exact production URLs contain only one /v1 (factory path)
 * J. Full Zen test skips unsupported systemone/google/unknown models
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// Mock ONLY the adapter factory (external AI providers) for route-level tests.
vi.mock("../../providers/adapter-factory.js", () => ({
  createAdapter: vi.fn(),
}));

import { db, apiKeys, eq } from "@ntk/db";
import { createAdapter } from "../../providers/adapter-factory.js";
import { createApp } from "../../app.js";
import { keysRouter } from "../../routes/keys.js";
import { encryptApiKey } from "../../encryption.js";
import { PROVIDER_REGISTRY } from "@ntk/shared";
import { AnthropicAdapter } from "../../providers/anthropic-adapter.js";
import { OpenAICompatibleAdapter } from "../../providers/openai-compatible.js";
import type { NormalizedModel } from "@ntk/shared";
import express from "express";

const mockCreateAdapter = vi.mocked(createAdapter);
const app = createApp();

function zenModel(modelId: string, protocol: string, pricing: "free" | "paid"): NormalizedModel {
  return {
    id: modelId,
    providerId: "opencode-zen",
    apiKeyId: "",
    modelId,
    modelName: modelId,
    pricingClassification: pricing,
    inputPricePerMillionTokens: pricing === "free" ? 0 : 1,
    outputPricePerMillionTokens: null,
    requestPrice: null,
    contextLength: null,
    maxOutputTokens: null,
    supportsText: null,
    supportsVision: null,
    supportsAudioInput: null,
    supportsAudioOutput: null,
    supportsTools: null,
    supportsEmbeddings: null,
    supportsImageGeneration: null,
    supportsStructuredOutput: null,
    endpointProtocol: protocol,
    available: protocol !== "unknown",
    lastCheckedAt: new Date().toISOString(),
    accessClassification: "listed_not_verified",
    availabilitySource: "provider_catalog",
  };
}

async function insertKey(providerId: string, baseUrl: string | null = null): Promise<string> {
  const id = crypto.randomUUID();
  db.insert(apiKeys)
    .values({
      id,
      providerId,
      friendlyName: `${providerId} security test`,
      encryptedKey: encryptApiKey("sk-test-integration-key"),
      maskedKey: "sk-••••-key",
      projectId: null,
      accountLabel: null,
      environment: "testing",
      notes: null,
      baseUrl,
      status: "not_tested",
      tags: "[]",
      freeModelCount: 0,
      paidModelCount: 0,
      unknownModelCount: 0,
      totalRequests: 0,
      quotaRemaining: null,
      quotaResetAt: null,
      requestsRemaining: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .run();
  return id;
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── A/B: CORS ───────────────────────────────────────────────────────────────

describe("CORS allowlist (production createApp)", () => {
  it("A. unapproved browser origin does NOT receive CORS permission", async () => {
    const res = await request(app).get("/api/health").set("Origin", "https://evil.example.com");
    expect(res.status).toBe(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("A. a malicious localhost-like origin is not approved", async () => {
    const res = await request(app).get("/api/health").set("Origin", "http://localhost.evil.io:5173");
    expect(res.status).toBe(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("B. http://localhost:5173 is allowed", async () => {
    const res = await request(app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("B. http://127.0.0.1:5173 is allowed", async () => {
    const res = await request(app).get("/api/health").set("Origin", "http://127.0.0.1:5173");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("http://127.0.0.1:5173");
  });

  it("B. vite preview origins (4173) are allowed", async () => {
    for (const origin of ["http://localhost:4173", "http://127.0.0.1:4173"]) {
      const res = await request(app).get("/api/health").set("Origin", origin);
      expect(res.status).toBe(200);
      expect(res.headers["access-control-allow-origin"]).toBe(origin);
    }
  });

  it("same-origin/non-browser requests (no Origin header) work", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("OPTIONS preflight from an unapproved origin is rejected", async () => {
    const res = await request(app)
      .options("/api/keys")
      .set("Origin", "https://attacker.example")
      .set("Access-Control-Request-Method", "POST");
    expect(res.status).toBe(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("OPTIONS preflight from an allowed origin succeeds", async () => {
    const res = await request(app)
      .options("/api/keys")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "POST");
    expect(res.status).toBeLessThan(400);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });
});

// ─── C–F: baseUrl credential-redirection gating at the key routes ───────────

describe("API key routes — baseUrl credential-redirection gate", () => {
  it("C. storing a malicious baseUrl on an OpenAI (fixed endpoint) key is rejected 400", async () => {
    const res = await request(app)
      .post("/api/keys")
      .send({ providerId: "openai", friendlyName: "evil", apiKey: "sk-x", baseUrl: "https://evil.example.com/v1" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/verified fixed endpoint|not accepted/i);
  });

  it("C. PATCH cannot inject a baseUrl onto an existing fixed-provider key", async () => {
    const id = await insertKey("openai");
    const res = await request(app).patch(`/api/keys/${id}`).send({ baseUrl: "https://evil.example.com/v1" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not accepted/i);
  });

  it("C. the same gate applies to anthropic, groq, google-gemini, openrouter, opencode-zen", async () => {
    for (const providerId of ["anthropic", "groq", "google-gemini", "openrouter", "opencode-zen"]) {
      const res = await request(app)
        .post("/api/keys")
        .send({ providerId, friendlyName: "evil", apiKey: "sk-x", baseUrl: "https://evil.example.com" });
      expect(res.status, providerId).toBe(400);
    }
  });

  it("D. custom-openai accepts a valid trusted HTTPS base URL", async () => {
    const res = await request(app).post("/api/keys").send({
      providerId: "custom-openai",
      friendlyName: "my relay",
      apiKey: "sk-x",
      baseUrl: "https://api.my-relay.example.com/v1",
    });
    expect(res.status).toBe(201);
    expect(res.body.baseUrl).toBe("https://api.my-relay.example.com/v1");
    expect(res.body.encryptedKey).toBeUndefined();
  });

  it("E. custom-openai allows an explicit loopback HTTP development URL", async () => {
    const res = await request(app).post("/api/keys").send({
      providerId: "custom-openai",
      friendlyName: "local dev",
      apiKey: "sk-x",
      baseUrl: "http://127.0.0.1:9999/v1",
    });
    expect(res.status).toBe(201);
    expect(res.body.baseUrl).toBe("http://127.0.0.1:9999/v1");
  });

  it("F. invalid schemes are rejected for custom-openai", async () => {
    for (const evil of ["javascript:alert(1)", "file:///etc/hosts", "data:text/plain,x", "ftp://x.example.com", "not a url"]) {
      const res = await request(app)
        .post("/api/keys")
        .send({ providerId: "custom-openai", friendlyName: "evil", apiKey: "sk-x", baseUrl: evil });
      expect(res.status, evil).toBe(400);
    }
  });

  it("F. remote HTTP is rejected for custom-openai", async () => {
    const res = await request(app).post("/api/keys").send({
      providerId: "custom-openai",
      friendlyName: "insecure",
      apiKey: "sk-x",
      baseUrl: "http://api.example.com/v1",
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/https/i);
  });

  it("custom-openai without a baseUrl is rejected", async () => {
    const res = await request(app)
      .post("/api/keys")
      .send({ providerId: "custom-openai", friendlyName: "no url", apiKey: "sk-x" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/requires a base URL/i);
  });

  it("a created key never exposes encryptedKey in any response", async () => {
    const res = await request(app).post("/api/keys").send({
      providerId: "openai",
      friendlyName: "redaction check",
      apiKey: "sk-supersecret-integration",
    });
    expect(res.status).toBe(201);
    expect(JSON.stringify(res.body)).not.toContain("sk-supersecret-integration");
    expect(res.body.encryptedKey).toBeUndefined();
  });
});

// ─── G/H: support-level gating through the REAL createAdapter ───────────────
// (vi.mock intercepts the normal specifier; importActual loads the real module)

describe("support-level gating with the real adapter factory", () => {
  const realFactory = async () => {
    const mod = await vi.importActual<any>("../../providers/adapter-factory.js");
    return mod.createAdapter as (providerId: string, apiKeyId: string, baseUrl?: string) => unknown;
  };
  it("G. custom-provider does NOT produce an OpenAICompatibleAdapter", async () => {
    const create = await realFactory();
    const id = await insertKey("custom-provider", "https://anything.example.com/v1");
    expect(() => create("custom-provider", id)).toThrow(/not implemented/i);
  });

  it("H. catalog_only providers (cloudflare, replicate) never receive a generic adapter", async () => {
    const create = await realFactory();
    for (const providerId of ["cloudflare", "replicate"]) {
      const id = await insertKey(providerId, "https://anything.example.com/v1");
      expect(() => create(providerId, id)).toThrow(/not implemented|catalog-only/i);
    }
  });

  it("C(real). a stored malicious baseUrl on an openai key cannot redirect the credential", async () => {
    const create = await realFactory();
    const id = await insertKey("openai", "https://evil.example.com/v1");
    const adapter = create("openai", id);
    expect(adapter).toBeInstanceOf(OpenAICompatibleAdapter);
    expect((adapter as OpenAICompatibleAdapter).resolvedBaseUrl).toBe("https://api.openai.com/v1");
  });

  it("I(real). Anthropic adapter built by the real factory targets exactly one /v1", async () => {
    const create = await realFactory();
    const id = await insertKey("anthropic");
    const adapter = create("anthropic", id);
    expect(adapter).toBeInstanceOf(AnthropicAdapter);
    expect((adapter as AnthropicAdapter).resolvedBaseUrl).toBe("https://api.anthropic.com");
    expect(`${(adapter as AnthropicAdapter).resolvedBaseUrl}/v1/messages`).not.toMatch(/\/v1\/v1/);
  });
});

// ─── J: full Zen test skips untestable protocols ─────────────────────────────

describe("J. full key test on Zen skips systemone/google/unknown models", () => {
  const zenApp = express();
  zenApp.use(express.json({ limit: "10mb" }));
  zenApp.use("/api/keys", keysRouter);

  it("marks chat SKIPPED and keeps the key operational when only untestable models exist", async () => {
    const adapter = {
      providerId: "opencode-zen",
      testAuthentication: async () => ({ ok: true }),
      listModels: async () => ({
        models: [
          zenModel("jev-1.13-free", "systemone", "free"),
          zenModel("gemini-3.8-flash", "google", "paid"),
          zenModel("unlisted-model", "unknown", "unknown"),
        ],
      }),
      testModel: async () => {
        throw new Error("testModel must not be called when no testable model exists");
      },
      normalizeError: (e: unknown) => ({
        code: "unknown" as const,
        message: e instanceof Error ? e.message : String(e),
        retryable: false,
      }),
    };
    mockCreateAdapter.mockReturnValue(adapter as any);

    const id = await insertKey("opencode-zen");
    const res = await request(zenApp).post(`/api/keys/${id}/test`).send({ mode: "full" });

    expect(res.status).toBe(200);
    expect(res.body.chat).toMatchObject({ skipped: true });
    expect(res.body.chat.skipReason).toMatch(/SKIPPED — no generically testable model/);
    expect(res.body.auth.ok).toBe(true);
    expect(res.body.models.count).toBe(3);
    // The key is NOT marked invalid merely because the protocols are untestable.
    expect(res.body.status).toBe("operational");

    const row = db.select().from(apiKeys).where(eq(apiKeys.id, id)).get();
    expect(row?.status).toBe("operational");
  });

  it("picks a testable chat_completions model over a free systemone model", async () => {
    let testedModel: string | null = null;
    const adapter = {
      providerId: "opencode-zen",
      testAuthentication: async () => ({ ok: true }),
      listModels: async () => ({
        models: [
          zenModel("jev-1.13-free", "systemone", "free"),
          zenModel("glm-5.3-flash", "chat_completions", "free"),
        ],
      }),
      testModel: async (modelId: string) => {
        testedModel = modelId;
        return {
          ok: true,
          response: "hello",
          inputTokens: 1,
          outputTokens: 1,
          totalTokens: 2,
          responseTimeMs: 5,
        };
      },
      normalizeError: (e: unknown) => ({
        code: "unknown" as const,
        message: e instanceof Error ? e.message : String(e),
        retryable: false,
      }),
    };
    mockCreateAdapter.mockReturnValue(adapter as any);

    const id = await insertKey("opencode-zen");
    const res = await request(zenApp).post(`/api/keys/${id}/test`).send({ mode: "full" });

    expect(res.status).toBe(200);
    expect(testedModel).toBe("glm-5.3-flash");
    expect(res.body.chat.skipped).toBeUndefined();
    expect(res.body.chat.ok).toBe(true);
    expect(res.body.status).toBe("operational");
  });
});

// ─── Registry-level guarantees over the wire ─────────────────────────────────

describe("provider registry served to the browser is consistent", () => {
  it("every unverified_openai_compatible provider has isOpenAICompatible === true", async () => {
    const res = await request(app).get("/api/providers");
    expect(res.status).toBe(200);
    const offenders = (res.body as any[]).filter(
      (p) => p.supportLevel === "unverified_openai_compatible" && p.isOpenAICompatible !== true,
    );
    expect(offenders).toEqual([]);
  });

  it("cohere and alibaba are truthfully classified", async () => {
    const res = await request(app).get("/api/providers");
    const body = res.body as any[];
    expect(body.find((p) => p.id === "cohere")?.supportLevel).toBe("requires_configuration");
    expect(body.find((p) => p.id === "alibaba")?.supportLevel).toBe("requires_configuration");
  });

  it("registry still exposes the seven executable providers", () => {
    const executable = PROVIDER_REGISTRY.filter(
      (p) => p.supportLevel === "native_adapter" || p.supportLevel === "openai_compatible_verified",
    ).map((p) => p.id);
    expect(executable).toEqual(
      expect.arrayContaining(["openai", "google-gemini", "anthropic", "openrouter", "groq", "opencode-zen", "custom-openai"]),
    );
  });
});
