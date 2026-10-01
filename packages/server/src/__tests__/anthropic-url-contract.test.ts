/**
 * Exact URL contract for Anthropic THROUGH THE ADAPTER FACTORY PATH (not just
 * a directly instantiated AnthropicAdapter).
 *
 * V10 defect being locked out: the factory supplied
 * https://api.anthropic.com/v1 while the adapter appends /v1/..., producing
 * invalid https://api.anthropic.com/v1/v1/... URLs. The factory now supplies
 * the bare origin and the adapter owns the /v1 prefix.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("node-fetch", () => ({ default: vi.fn() }));
import fetch from "node-fetch";
const mockFetch = vi.mocked(fetch);

// Mock @ntk/db: the factory reads the key row through the real db module.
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
import { AnthropicAdapter, normalizeAnthropicBaseUrl } from "../providers/anthropic-adapter.js";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function anthropicKeyRow() {
  return {
    id: "test-key-id",
    providerId: "anthropic",
    encryptedKey: "enc-abc123",
    baseUrl: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockReturnValue(anthropicKeyRow());
  mockFetch.mockResolvedValue(jsonResponse({ data: [], has_more: false, first_id: null, last_id: null }) as any);
});

describe("Anthropic exact production URLs (factory path)", () => {
  it("authentication requests exactly https://api.anthropic.com/v1/models", async () => {
    const adapter = createAdapter("anthropic", "test-key-id");
    await adapter.testAuthentication();
    expect(mockFetch).toHaveBeenCalled();
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toBe("https://api.anthropic.com/v1/models");
    expect(url).not.toMatch(/\/v1\/v1/);
  });

  it("model discovery requests https://api.anthropic.com/v1/models?limit=100", async () => {
    const adapter = createAdapter("anthropic", "test-key-id");
    await adapter.listModels();
    expect(mockFetch).toHaveBeenCalled();
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toBe("https://api.anthropic.com/v1/models?limit=100");
    expect(url).not.toMatch(/\/v1\/v1/);
  });

  it("generation requests exactly https://api.anthropic.com/v1/messages", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse({ content: [{ type: "text", text: "Hello" }], usage: { input_tokens: 3, output_tokens: 2 } }) as any,
    );
    const adapter = createAdapter("anthropic", "test-key-id");
    await adapter.testModel("claude-sonnet-5", "Say hello", 20);
    expect(mockFetch).toHaveBeenCalled();
    const url = String(mockFetch.mock.calls[0][0]);
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(url).not.toMatch(/\/v1\/v1/);
  });

  it("no factory-produced URL anywhere contains /v1/v1", async () => {
    const adapter = createAdapter("anthropic", "test-key-id") as AnthropicAdapter;
    expect(adapter.resolvedBaseUrl).toBe("https://api.anthropic.com");
    await adapter.testAuthentication();
    await adapter.listModels();
    await adapter.testModel("claude-sonnet-5");
    for (const call of mockFetch.mock.calls) {
      expect(String(call[0])).not.toMatch(/\/v1\/v1/);
    }
  });
});

describe("normalizeAnthropicBaseUrl — accidental /v1 in user-supplied bases", () => {
  it("strips a trailing /v1", () => {
    expect(normalizeAnthropicBaseUrl("https://api.anthropic.com/v1")).toBe("https://api.anthropic.com");
    expect(normalizeAnthropicBaseUrl("https://api.anthropic.com/v1/")).toBe("https://api.anthropic.com");
  });

  it("strips repeated trailing slashes before /v1", () => {
    expect(normalizeAnthropicBaseUrl("https://api.anthropic.com//v1///")).toBe("https://api.anthropic.com");
  });

  it("keeps a bare origin unchanged", () => {
    expect(normalizeAnthropicBaseUrl("https://api.anthropic.com")).toBe("https://api.anthropic.com");
    expect(normalizeAnthropicBaseUrl("https://api.anthropic.com/")).toBe("https://api.anthropic.com");
  });

  it("is case-insensitive for the /v1 suffix", () => {
    expect(normalizeAnthropicBaseUrl("https://api.anthropic.com/V1")).toBe("https://api.anthropic.com");
  });

  it("normalization applies through the adapter constructor", () => {
    const adapter = new AnthropicAdapter("k", "https://api.anthropic.com/v1/");
    expect(adapter.resolvedBaseUrl).toBe("https://api.anthropic.com");
  });
});
