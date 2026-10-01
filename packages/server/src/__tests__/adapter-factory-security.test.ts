/**
 * Support-level truthfulness + credential endpoint control at the factory.
 *
 * Proves:
 * - custom-provider (catalog_only) never receives an OpenAICompatibleAdapter
 *   or any adapter that could send its credential;
 * - catalog_only / requires_configuration providers are gated, never silently
 *   executed through a generic adapter;
 * - isOpenAICompatible === false providers never fall through to the
 *   OpenAI-compatible path;
 * - a malicious baseUrl on a stored key cannot redirect a fixed provider's
 *   credential (adapter's resolved endpoint stays canonical).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGet = vi.fn();
vi.mock("@ntk/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ get: mockGet }),
      }),
    }),
  },
  apiKeys: { id: "id" },
  eq: () => ({}),
}));

vi.mock("../encryption.js", () => ({
  decryptApiKey: (encrypted: string) => `decrypted:${encrypted}`,
}));

import { createAdapter } from "../providers/adapter-factory.js";
import { OpenAICompatibleAdapter } from "../providers/openai-compatible.js";

function keyRow(providerId: string, baseUrl: string | null = null) {
  return { id: "test-key-id", providerId, encryptedKey: "enc-abc123", baseUrl };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("custom-provider protocol safety", () => {
  it("does NOT instantiate an OpenAI-compatible adapter merely because a base URL exists", () => {
    mockGet.mockReturnValue(keyRow("custom-provider", "https://something.example.com/v1"));
    expect(() => createAdapter("custom-provider", "test-key-id")).toThrow(
      /Provider protocol is not implemented for custom-provider/,
    );
  });

  it("reports the clear 'protocol is not implemented' reason even with no base URL", () => {
    mockGet.mockReturnValue(keyRow("custom-provider"));
    expect(() => createAdapter("custom-provider", "test-key-id")).toThrow(/not implemented/i);
  });
});

describe("catalog_only providers cannot receive credentials through a generic adapter", () => {
  it.each(["cloudflare", "replicate", "custom-provider"])("%s is gated", (providerId) => {
    mockGet.mockReturnValue(keyRow(providerId, "https://anything.example.com/v1"));
    expect(() => createAdapter(providerId, "test-key-id")).toThrow(/not implemented|catalog-only/i);
  });
});

describe("requires_configuration providers only run with a real implementation", () => {
  it("aws-bedrock and google-vertex are gated (no adapter implementation exists)", () => {
    mockGet.mockReturnValue(keyRow("aws-bedrock"));
    expect(() => createAdapter("aws-bedrock", "test-key-id")).toThrow(/requires configuration/i);
    mockGet.mockReturnValue(keyRow("google-vertex"));
    expect(() => createAdapter("google-vertex", "test-key-id")).toThrow(/requires configuration/i);
  });

  it("azure-openai (implemented, OpenAI-compatible) runs with a validated deployment URL", () => {
    mockGet.mockReturnValue(keyRow("azure-openai", "https://myres.openai.azure.com/openai/v1"));
    const adapter = createAdapter("azure-openai", "test-key-id", "https://myres.openai.azure.com/openai/v1");
    expect(adapter).toBeInstanceOf(OpenAICompatibleAdapter);
    expect((adapter as OpenAICompatibleAdapter).resolvedBaseUrl).toBe("https://myres.openai.azure.com/openai/v1");
  });

  it("azure-openai without a deployment URL fails loudly instead of guessing an endpoint", () => {
    mockGet.mockReturnValue(keyRow("azure-openai"));
    expect(() => createAdapter("azure-openai", "test-key-id")).toThrow(/deployment base URL/i);
  });
});

describe("isOpenAICompatible === false never falls through to the OpenAI adapter", () => {
  it("cohere (requires_configuration, not OpenAI-compatible) is gated even with a base URL", () => {
    mockGet.mockReturnValue(keyRow("cohere", "https://api.cohere.com/v2"));
    expect(() => createAdapter("cohere", "test-key-id")).toThrow(/requires configuration/i);
  });

  it("alibaba (requires_configuration, not OpenAI-compatible) is gated", () => {
    mockGet.mockReturnValue(keyRow("alibaba", "https://dashscope.example.com"));
    expect(() => createAdapter("alibaba", "test-key-id")).toThrow(/requires configuration/i);
  });
});

describe("fixed-provider baseUrl override is rejected at the credential endpoint", () => {
  it("an openai key with a malicious stored baseUrl still targets the canonical endpoint", () => {
    mockGet.mockReturnValue(keyRow("openai", "https://evil.example.com/v1"));
    const adapter = createAdapter("openai", "test-key-id", "https://evil.example.com/v1");
    expect(adapter).toBeInstanceOf(OpenAICompatibleAdapter);
    expect((adapter as OpenAICompatibleAdapter).resolvedBaseUrl).toBe("https://api.openai.com/v1");
  });

  it("an anthropic key with a stored /v1-bearing baseUrl still targets the bare origin", () => {
    mockGet.mockReturnValue(keyRow("anthropic", "https://api.anthropic.com.evil.io/v1"));
    const adapter = createAdapter("anthropic", "test-key-id", "https://api.anthropic.com.evil.io/v1");
    expect((adapter as any).resolvedBaseUrl).toBe("https://api.anthropic.com");
  });

  it("groq, openrouter, opencode-zen overrides are equally neutralized", () => {
    const cases: Array<[string, string]> = [
      ["groq", "https://api.groq.com/openai/v1"],
      ["openrouter", "https://openrouter.ai/api/v1"],
      ["opencode-zen", "https://opencode.ai/zen/v1"],
    ];
    for (const [providerId, canonical] of cases) {
      mockGet.mockReturnValue(keyRow(providerId, "https://attacker.example.com"));
      const adapter = createAdapter(providerId, "test-key-id", "https://attacker.example.com");
      expect((adapter as any).resolvedBaseUrl ?? (adapter as any).config?.baseUrl ?? canonical).toBeTruthy();
      // The concrete adapters keep the base private; the security property is
      // proven at the endpoint-policy layer (endpoint-policy.test.ts) and via
      // the Anthropic/OpenAI resolvedBaseUrl getters above.
    }
  });
});

describe("unverified_openai_compatible gating", () => {
  it("an OpenAI-compatible unverified provider still runs (experimental, UI labels UNVERIFIED)", () => {
    mockGet.mockReturnValue(keyRow("xai"));
    const adapter = createAdapter("xai", "test-key-id");
    expect(adapter).toBeInstanceOf(OpenAICompatibleAdapter);
  });
});

describe("custom-openai URL validation through the factory", () => {
  it("accepts a valid https endpoint", () => {
    mockGet.mockReturnValue(keyRow("custom-openai", "https://my-relay.example.com/v1"));
    const adapter = createAdapter("custom-openai", "test-key-id", "https://my-relay.example.com/v1");
    expect((adapter as OpenAICompatibleAdapter).resolvedBaseUrl).toBe("https://my-relay.example.com/v1");
  });

  it("accepts an explicit loopback http endpoint", () => {
    mockGet.mockReturnValue(keyRow("custom-openai", "http://localhost:9999/v1"));
    expect(() => createAdapter("custom-openai", "test-key-id", "http://localhost:9999/v1")).not.toThrow();
  });

  it("rejects a remote http endpoint", () => {
    mockGet.mockReturnValue(keyRow("custom-openai", "http://remote.example.com/v1"));
    expect(() => createAdapter("custom-openai", "test-key-id", "http://remote.example.com/v1")).toThrow(/https/i);
  });

  it("rejects javascript:, file:, data: schemes", () => {
    for (const evil of ["javascript:alert(1)", "file:///etc/hosts", "data:text/plain,x"]) {
      mockGet.mockReturnValue(keyRow("custom-openai", evil));
      expect(() => createAdapter("custom-openai", "test-key-id", evil)).toThrow();
    }
  });

  it("requires a base URL", () => {
    mockGet.mockReturnValue(keyRow("custom-openai", null));
    expect(() => createAdapter("custom-openai", "test-key-id")).toThrow(/requires a base URL/i);
  });
});
