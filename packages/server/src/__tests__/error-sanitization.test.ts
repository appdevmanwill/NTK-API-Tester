/**
 * Error sanitization tests: provider error paths must never expose or
 * persist API keys, authorization headers, or full raw response bodies.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { sanitizeProviderErrorDetail, providerHttpErrorMessage } from "@ntk/shared";

vi.mock("node-fetch", () => ({
  default: vi.fn(),
}));

import fetch from "node-fetch";
import { OpenAICompatibleAdapter } from "../providers/openai-compatible.js";
import { AnthropicAdapter } from "../providers/anthropic-adapter.js";
import { OpenCodeZenAdapter } from "../providers/opencode-zen-adapter.js";

const mockFetch = vi.mocked(fetch);

const SECRET = "sk-live-abcdefghijklmnop123456";

function errorResponse(status: number, body: unknown): Response {
  return {
    ok: false,
    status,
    headers: { forEach: (_cb: (value: string, key: string) => void) => {} },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => body,
  } as unknown as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sanitizeProviderErrorDetail (shared production sanitizer)", () => {
  it("extracts error.message from a JSON provider body", () => {
    const detail = sanitizeProviderErrorDetail(JSON.stringify({ error: { code: 401, type: "invalid_request_error", message: "Incorrect API key provided" } }));
    expect(detail).toContain("Incorrect API key provided");
  });

  it("redacts OpenAI-style secret keys", () => {
    const detail = sanitizeProviderErrorDetail(`HTTP 401: key sk-abcdefghijklmnop12345 was rejected`);
    expect(detail).not.toContain("sk-abcdefghijklmnop12345");
    expect(detail).toContain("[REDACTED]");
  });

  it("redacts Bearer tokens and Authorization headers", () => {
    const detail = sanitizeProviderErrorDetail(`Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secret.secret`);
    expect(detail).not.toContain("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9");
    expect(detail).toContain("[REDACTED]");
  });

  it("redacts api_key style assignments", () => {
    const detail = sanitizeProviderErrorDetail(`request failed for api_key = "gsk_abcdef1234567890abcdef"`);
    expect(detail).not.toContain("gsk_abcdef1234567890abcdef");
  });

  it("redacts long hex blobs", () => {
    const detail = sanitizeProviderErrorDetail(`signature a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4 mismatch`);
    expect(detail).not.toContain("a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4");
  });

  it("truncates very long bodies to a bounded length", () => {
    const detail = sanitizeProviderErrorDetail("x".repeat(10000));
    expect(detail.length).toBeLessThanOrEqual(200);
  });

  it("collapses multi-line bodies to the first meaningful line", () => {
    const detail = sanitizeProviderErrorDetail("<html>\n<head><title>502 Bad Gateway</title></head>\n<body>nginx</body>\n</html>");
    expect(detail).toBe("<html>");
  });

  it("handles non-JSON plaintext errors", () => {
    expect(sanitizeProviderErrorDetail("upstream connect error")).toBe("upstream connect error");
  });

  it("returns empty string for null/undefined", () => {
    expect(sanitizeProviderErrorDetail(null)).toBe("");
    expect(sanitizeProviderErrorDetail(undefined)).toBe("");
  });
});

describe("providerHttpErrorMessage", () => {
  it("produces a bounded message with status reason and sanitized detail", () => {
    const secret = "k-1234567890abcdef1234567890abcdef";
    const msg = providerHttpErrorMessage(401, JSON.stringify({ error: { message: `bad key ${secret}` } }));
    expect(msg).toContain("HTTP 401 (Unauthorized)");
    expect(msg).toContain("bad key");
    expect(msg).not.toContain(secret);
    expect(msg.length).toBeLessThan(300);
  });

  it("omits the detail entirely when the body is empty", () => {
    expect(providerHttpErrorMessage(503, "")).toBe("HTTP 503 (Service Unavailable)");
  });

  it("handles non-mapped statuses", () => {
    expect(providerHttpErrorMessage(418, "teapot")).toBe("HTTP 418: teapot");
  });
});

describe("Adapters never surface raw provider bodies or secrets", () => {
  const leakyBody = { error: { message: `Incorrect API key ${SECRET} provided`, type: "invalid_request_error" } };

  it("OpenAICompatibleAdapter.testAuthentication sanitizes the error", async () => {
    mockFetch.mockResolvedValue(errorResponse(401, leakyBody) as any);
    const adapter = new OpenAICompatibleAdapter({ providerId: "openai", baseUrl: "https://api.example.com/v1", apiKey: SECRET });

    const auth = await adapter.testAuthentication();
    expect(auth.ok).toBe(false);
    expect(auth.error).toContain("401");
    expect(auth.error).not.toContain(SECRET);
  });

  it("OpenAICompatibleAdapter.testModel sanitizes the error", async () => {
    mockFetch.mockResolvedValue(errorResponse(429, leakyBody) as any);
    const adapter = new OpenAICompatibleAdapter({ providerId: "openai", baseUrl: "https://api.example.com/v1", apiKey: SECRET });

    const result = await adapter.testModel("gpt-4o", "hi", 5);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("429");
    expect(result.error).not.toContain(SECRET);
    expect(result.error!.length).toBeLessThan(300);
  });

  it("AnthropicAdapter sanitizes auth, listModels and testModel errors", async () => {
    const adapter = new AnthropicAdapter(SECRET);

    mockFetch.mockResolvedValue(errorResponse(401, leakyBody) as any);
    const auth = await adapter.testAuthentication();
    expect(auth.ok).toBe(false);
    expect(auth.error).not.toContain(SECRET);

    mockFetch.mockResolvedValue(errorResponse(403, leakyBody) as any);
    const listed = await adapter.listModels();
    expect(listed.error).not.toContain(SECRET);

    mockFetch.mockResolvedValue(errorResponse(529, leakyBody) as any);
    const gen = await adapter.testModel("claude-sonnet-5", "hi", 5);
    expect(gen.ok).toBe(false);
    expect(gen.error).not.toContain(SECRET);
  });

  it("OpenCodeZenAdapter sanitizes auth, listModels and testModel errors", async () => {
    const adapter = new OpenCodeZenAdapter(SECRET);

    mockFetch.mockResolvedValue(errorResponse(401, leakyBody) as any);
    const auth = await adapter.testAuthentication();
    expect(auth.ok).toBe(false);
    expect(auth.error).not.toContain(SECRET);

    mockFetch.mockResolvedValue(errorResponse(429, leakyBody) as any);
    const listed = await adapter.listModels();
    expect(listed.error).not.toContain(SECRET);

    mockFetch.mockResolvedValue(errorResponse(500, leakyBody) as any);
    const gen = await adapter.testModel("gpt-5.5", "hi", 5);
    expect(gen.ok).toBe(false);
    expect(gen.error).not.toContain(SECRET);
  });

  it("raw HTML bodies are collapsed to a single short line", async () => {
    const longHtml = `<html><body>${"pad".repeat(500)}</body></html>\nsecond line`;
    mockFetch.mockResolvedValue(errorResponse(502, longHtml) as any);
    const adapter = new OpenAICompatibleAdapter({ providerId: "openai", baseUrl: "https://api.example.com/v1", apiKey: SECRET });

    const auth = await adapter.testAuthentication();
    expect(auth.error!.length).toBeLessThan(300);
    expect(auth.error).not.toContain("second line");
  });
});
