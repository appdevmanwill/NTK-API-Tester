/**
 * Contract tests for the Anthropic Models API (GET /v1/models) against the
 * CURRENT documented response shape:
 * - model fields: id, display_name, max_input_tokens, max_tokens,
 *   capabilities.<feature>.supported
 * - pagination: has_more / last_id used as after_id cursor
 * The network layer is stubbed; everything else is the real adapter.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("node-fetch", () => ({
  default: vi.fn(),
}));

import fetch from "node-fetch";
import { AnthropicAdapter } from "../providers/anthropic-adapter.js";

const mockFetch = vi.mocked(fetch);

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function page(data: any[], opts: { has_more?: boolean; last_id?: string | null; first_id?: string | null } = {}) {
  return {
    data,
    has_more: opts.has_more ?? false,
    first_id: opts.first_id ?? (data[0]?.id ?? null),
    last_id: opts.last_id ?? (data[data.length - 1]?.id ?? null),
  };
}

const model = (overrides: Partial<Record<string, unknown>> & { id: string }) => ({
  type: "model",
  display_name: overrides.id.toUpperCase(),
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AnthropicAdapter.listModels — current Models API contract", () => {
  it("normalizes a single page of models", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(page([
        model({
          id: "claude-sonnet-5",
          display_name: "Claude Sonnet 5",
          max_input_tokens: 190000,
          max_tokens: 64000,
          capabilities: {
            image_input: { supported: true },
            structured_outputs: { supported: false },
          },
        }),
      ])) as any,
    );

    const adapter = new AnthropicAdapter("test-key");
    const { models, error } = await adapter.listModels();

    expect(error).toBeUndefined();
    expect(models.length).toBe(1);
    const m = models[0];
    expect(m.modelId).toBe("claude-sonnet-5");
    expect(m.modelName).toBe("Claude Sonnet 5");
    // Current documented fields — NOT the obsolete context_window/max_output_tokens.
    expect(m.contextLength).toBe(190000);
    expect(m.maxOutputTokens).toBe(64000);
    expect(m.supportsVision).toBe(true);
    expect(m.supportsStructuredOutput).toBe(false);
    expect(m.endpointProtocol).toBe("messages");
  });

  it("follows has_more/last_id pagination across multiple pages", async () => {
    const calls: string[] = [];
    mockFetch.mockImplementation(async (url: any) => {
      const href = typeof url === "string" ? url : url.toString();
      calls.push(href);
      if (!href.includes("after_id")) {
        return jsonResponse(page(
          [model({ id: "model-a" })],
          { has_more: true, last_id: "model-a" },
        )) as any;
      }
      if (href.includes("after_id=model-a")) {
        return jsonResponse(page(
          [model({ id: "model-b" })],
          { has_more: true, last_id: "model-b" },
        )) as any;
      }
      return jsonResponse(page([model({ id: "model-c" })], { has_more: false, last_id: "model-c" })) as any;
    });

    const adapter = new AnthropicAdapter("test-key");
    const { models } = await adapter.listModels();

    expect(models.map((m) => m.modelId)).toEqual(["model-a", "model-b", "model-c"]);
    expect(calls.length).toBe(3);
    expect(calls[1]).toContain("after_id=model-a");
    expect(calls[2]).toContain("after_id=model-b");
  });

  it("stops when has_more is false on the first page", async () => {
    mockFetch.mockResolvedValue(jsonResponse(page([model({ id: "only" })])) as any);

    const adapter = new AnthropicAdapter("test-key");
    const { models } = await adapter.listModels();
    expect(models.map((m) => m.modelId)).toEqual(["only"]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("guards against a stuck cursor (has_more true but last_id not advancing)", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(page([model({ id: "model-a" })], { has_more: true, last_id: "model-a" })) as any,
    );

    const adapter = new AnthropicAdapter("test-key");
    const { models } = await adapter.listModels();
    // The second fetch repeats the same last_id, so pagination stops instead
    // of looping forever (a pathological provider may repeat the page).
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(models.every((m) => m.modelId === "model-a")).toBe(true);
  });

  it("normalizes structured capability entries from capabilities.<feature>.supported", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(page([
        model({
          id: "cap-model",
          capabilities: {
            vision: { supported: true }, // legacy-style key should NOT be read as image_input
            image_input: { supported: false },
            structured_outputs: { supported: true },
            batch: { supported: true },
          },
        }),
      ])) as any,
    );

    const adapter = new AnthropicAdapter("test-key");
    const { models } = await adapter.listModels();
    expect(models[0].supportsVision).toBe(false); // from image_input.supported, not "vision"
    expect(models[0].supportsStructuredOutput).toBe(true);
  });

  it("returns null for unknown/absent capability fields (never infers from names)", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(page([
        model({
          id: "unknown-caps",
          capabilities: {
            weird_future_feature: { supported: true },
            image_input: {}, // present but no supported boolean
          },
        }),
        model({ id: "no-caps", capabilities: null }),
      ])) as any,
    );

    const adapter = new AnthropicAdapter("test-key");
    const { models } = await adapter.listModels();

    const unknownCaps = models.find((m) => m.modelId === "unknown-caps")!;
    expect(unknownCaps.supportsVision).toBeNull(); // entry exists but no boolean
    expect(unknownCaps.supportsStructuredOutput).toBeNull();

    const noCaps = models.find((m) => m.modelId === "no-caps")!;
    expect(noCaps.supportsVision).toBeNull();
    expect(noCaps.supportsStructuredOutput).toBeNull();
    expect(noCaps.supportsTools).toBeNull(); // not part of the documented capability set
  });

  it("treats null max_input_tokens/max_tokens as null (not zero)", async () => {
    mockFetch.mockResolvedValue(
      jsonResponse(page([model({ id: "nulls", max_input_tokens: null, max_tokens: null })])) as any,
    );

    const adapter = new AnthropicAdapter("test-key");
    const { models } = await adapter.listModels();
    expect(models[0].contextLength).toBeNull();
    expect(models[0].maxOutputTokens).toBeNull();
  });

  it("sanitizes HTTP error bodies (no full raw provider response)", async () => {
    const secret = "sk-ant-secret-key-1234567890abcdef";
    mockFetch.mockResolvedValue(
      jsonResponse({ type: "error", error: { type: "authentication_error", message: `invalid x-api-key ${secret}` } }, 401) as any,
    );

    const adapter = new AnthropicAdapter("test-key");
    const auth = await adapter.testAuthentication();
    expect(auth.ok).toBe(false);
    expect(auth.error).toContain("401");
    expect(auth.error).not.toContain(secret);

    const listed = await adapter.listModels();
    // For listModels the mock returns the same 401 body.
    expect(listed.models).toHaveLength(0);
  });
});
