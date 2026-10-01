import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("node-fetch", () => ({ default: vi.fn() }));
import fetch from "node-fetch";
import { GroqAdapter } from "../providers/groq-adapter.js";
import { selectGenerationTokenModel } from "../services/model-selection.js";

const mockFetch = vi.mocked(fetch);
const adapter = () => new GroqAdapter({ baseUrl: "https://api.groq.com/openai/v1", apiKey: "dummy-contract-credential" });
function response(body: unknown, headers: Record<string, string> = {}) {
  return { ok: true, status: 200, json: async () => body, headers: new Headers(headers) } as any;
}
beforeEach(() => vi.clearAllMocks());

describe("Groq V12 live regression contracts", () => {
  it("uses published per-million pricing without claiming free-plan access", async () => {
    mockFetch.mockResolvedValue(response({ data: [
      { id: "openai/gpt-oss-20b", context_window: 131072, max_completion_tokens: 65536 },
      { id: "unrecognized-free", pricing: { input: 0, output: 0 } },
    ] }));
    const result = await adapter().listModels();
    expect(result.models[0]).toMatchObject({ providerId: "groq", pricingClassification: "paid",
      inputPricePerMillionTokens: 0.075, outputPricePerMillionTokens: 0.30,
      accessClassification: "listed_not_verified", contextLength: 131072, maxOutputTokens: 65536 });
    expect(result.models[1]).toMatchObject({ pricingClassification: "unknown", inputPricePerMillionTokens: null, endpointProtocol: "unknown" });
  });

  it("keeps speech and moderation out of safe generic selection without adding models", async () => {
    mockFetch.mockResolvedValue(response({ data: [
      { id: "canopylabs/orpheus-v1-english" }, { id: "whisper-large-v3" },
      { id: "meta-llama/llama-prompt-guard-2-22m" }, { id: "openai/gpt-oss-120b" },
      { id: "openai/gpt-oss-20b" }, { id: "qwen/qwen3.8-27b" },
    ] }));
    const result = await adapter().listModels();
    expect(result.models).toHaveLength(6);
    expect(result.models.slice(0, 3).every(m => m.endpointProtocol === "unknown")).toBe(true);
    expect(result.models[0]).toMatchObject({ pricingClassification: "paid", inputPricePerMillionTokens: null, supportsAudioOutput: true });
    expect(selectGenerationTokenModel(result.models)?.modelId).toBe("openai/gpt-oss-20b");
  });

  it("uses canonical chat, a bounded completion cap, and no tools or reasoning traces", async () => {
    mockFetch.mockResolvedValue(response({ choices: [{ message: { content: "NTK LIVE OK" } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
    const result = await adapter().testModel("openai/gpt-oss-20b", "Reply with exactly: NTK LIVE OK", 128);
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    const body = JSON.parse(mockFetch.mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ model: "openai/gpt-oss-20b", max_completion_tokens: 128, include_reasoning: false, reasoning_effort: "low" });
    expect(body.tools).toBeUndefined();
    expect(body.max_tokens).toBeUndefined();
    expect(result).toMatchObject({ ok: true, response: "NTK LIVE OK", inputTokens: 10, outputTokens: 5, totalTokens: 15 });
  });

  it("parses separate decimal reset windows and refuses malformed reset timestamps", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const a = adapter();
      (a as any).lastResponseHeaders = { "x-ratelimit-limit-requests": "1000", "x-ratelimit-limit-tokens": "8000",
        "x-ratelimit-reset-requests": "2m59.56s", "x-ratelimit-reset-tokens": "7.66s" };
      const quota = await a.getQuota();
      expect(quota?.requestResetAt).toBe(new Date(now + 179560).toISOString());
      expect(quota?.tokenResetAt).toBe(new Date(now + 7660).toISOString());
      expect(quota?.limitResetAt).toBeNull();
      (a as any).lastResponseHeaders["x-ratelimit-reset-requests"] = "12invalid";
      (a as any).lastResponseHeaders["x-ratelimit-reset-tokens"] = "12ms";
      expect((await a.getQuota())?.requestResetAt).toBeNull();
      expect((await a.getQuota())?.tokenResetAt).toBe(new Date(now + 12).toISOString());
    } finally { vi.restoreAllMocks(); }
  });
});
