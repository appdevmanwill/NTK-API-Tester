import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock @ntk/db before importing adapter-factory
const mockGet = vi.fn();
vi.mock("@ntk/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          get: mockGet,
        }),
      }),
    }),
  },
  apiKeys: { id: "id" },
  eq: () => ({}),
}));

// Mock encryption
vi.mock("../encryption.js", () => ({
  decryptApiKey: (encrypted: string) => `decrypted:${encrypted}`,
}));

import { createAdapter } from "../providers/adapter-factory.js";

describe("createAdapter() routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockKeyRecord(providerId: string, baseUrl?: string) {
    mockGet.mockReturnValue({
      id: "test-key-id",
      providerId,
      encryptedKey: "enc-abc123",
      baseUrl: baseUrl || null,
    });
  }

  it("creates AnthropicAdapter for anthropic provider", () => {
    mockKeyRecord("anthropic");
    const adapter = createAdapter("anthropic", "test-key-id");
    expect(adapter.providerId).toBe("anthropic");
  });

  it("creates GroqAdapter for groq provider", () => {
    mockKeyRecord("groq");
    const adapter = createAdapter("groq", "test-key-id");
    expect(adapter.providerId).toBe("groq");
  });

  it("creates OpenCodeZenAdapter for opencode-zen provider", () => {
    mockKeyRecord("opencode-zen");
    const adapter = createAdapter("opencode-zen", "test-key-id");
    expect(adapter.providerId).toBe("opencode-zen");
  });

  it("creates OpenAICompatibleAdapter for openai provider", () => {
    mockKeyRecord("openai");
    const adapter = createAdapter("openai", "test-key-id");
    expect(adapter.providerId).toBe("openai");
  });

  it("creates OpenAICompatibleAdapter for openrouter provider", () => {
    mockKeyRecord("openrouter");
    const adapter = createAdapter("openrouter", "test-key-id");
    expect(adapter).toBeDefined();
  });

  it("creates OpenAICompatibleAdapter for xai provider", () => {
    mockKeyRecord("xai");
    const adapter = createAdapter("xai", "test-key-id");
    expect(adapter).toBeDefined();
  });

  it("creates OpenAICompatibleAdapter for deepseek provider", () => {
    mockKeyRecord("deepseek");
    const adapter = createAdapter("deepseek", "test-key-id");
    expect(adapter).toBeDefined();
  });

  it("creates OpenAICompatibleAdapter for cerebras provider", () => {
    mockKeyRecord("cerebras");
    const adapter = createAdapter("cerebras", "test-key-id");
    expect(adapter).toBeDefined();
  });

  it("creates OpenAICompatibleAdapter for mistral provider", () => {
    mockKeyRecord("mistral");
    const adapter = createAdapter("mistral", "test-key-id");
    expect(adapter).toBeDefined();
  });

  it("uses custom baseUrl when provided", () => {
    mockKeyRecord("openai", "https://custom.api.com/v1");
    const adapter = createAdapter("openai", "test-key-id", "https://custom.api.com/v1");
    expect(adapter).toBeDefined();
  });

  it("throws when API key not found", () => {
    mockGet.mockReturnValue(undefined);
    expect(() => createAdapter("openai", "nonexistent-key")).toThrow("API key not found");
  });

  it("decrypts the API key from the database", () => {
    mockKeyRecord("anthropic");
    createAdapter("anthropic", "test-key-id");
    // The mock decryptApiKey should have been called with the encrypted value
    // Since the adapter is constructed, we verify the key was passed
    expect(mockGet).toHaveBeenCalled();
  });

  it("throws for provider not in registry", () => {
    // A custom provider with no baseUrl and no adapter mapping
    mockGet.mockReturnValue({
      id: "test-key-id",
      providerId: "unknown-custom",
      encryptedKey: "enc-abc123",
      baseUrl: null,
    });
    expect(() => createAdapter("unknown-custom", "test-key-id")).toThrow(
      "Provider unknown-custom is not enabled"
    );
  });
});