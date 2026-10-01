import { OpenAICompatibleAdapter, OpenAICompatibleConfig } from "./openai-compatible.js";
import type { NormalizedModel, NormalizedQuotaInfo } from "@ntk/shared";
import { GROQ_MODEL_METADATA } from "./groq-model-metadata.js";

export class GroqAdapter extends OpenAICompatibleAdapter {
  providerId = "groq";

  constructor(config: OpenAICompatibleConfig) {
    super({ ...config, baseUrl: config.baseUrl || "https://api.groq.com/openai/v1" });
  }

  protected override normalizeProviderModel(raw: any, model: NormalizedModel): NormalizedModel {
    const metadata = GROQ_MODEL_METADATA[model.modelId];
    return {
      ...model,
      pricingClassification: metadata ? "paid" : "unknown",
      inputPricePerMillionTokens: metadata?.input ?? null,
      outputPricePerMillionTokens: metadata?.output ?? null,
      endpointProtocol: metadata?.protocol ?? "unknown",
      supportsText: metadata?.text ?? null,
      supportsAudioInput: metadata?.audioInput ?? null,
      supportsAudioOutput: metadata?.audioOutput ?? null,
      contextLength: raw.context_window ?? model.contextLength,
      maxOutputTokens: raw.max_completion_tokens ?? model.maxOutputTokens,
      available: raw.active !== false,
    };
  }

  protected override generationBody(modelId: string, prompt: string, maxTokens: number): Record<string, unknown> {
    const body = super.generationBody(modelId, prompt, maxTokens);
    delete body.max_tokens;
    body.max_completion_tokens = maxTokens;
    body.include_reasoning = false;
    if (modelId === "openai/gpt-oss-20b" || modelId === "openai/gpt-oss-120b") body.reasoning_effort = "low";
    if (modelId === "qwen/qwen3.8-27b") body.reasoning_effort = "none";
    return body;
  }

  protected override getQuotaFromHeaders(): NormalizedQuotaInfo | null {
    const h = this.lastResponseHeaders;
    const rr = this.pInt(h["x-ratelimit-remaining-requests"]);
    const rl = this.pInt(h["x-ratelimit-limit-requests"]);
    const tr = this.pInt(h["x-ratelimit-remaining-tokens"]);
    const tl = this.pInt(h["x-ratelimit-limit-tokens"]);
    const ra = this.pInt(h["retry-after"]);
    if (rr === null && rl === null && tr === null && tl === null && ra === null) return null;
    
    // Groq has independent request and token windows - use provider_defined
    const hasRequestWindow = rr !== null || rl !== null;
    const hasTokenWindow = tr !== null || tl !== null;
    const replenishmentMode = (hasRequestWindow && hasTokenWindow) ? "mixed" : "provider_defined";
    
    return {
      requestsRemaining: rr, requestsLimit: rl,
      tokensRemaining: tr, tokensLimit: tl,
      creditsRemaining: null, currency: null,
      requestResetAt: parseGroqDuration(h["x-ratelimit-reset-requests"]),
      tokenResetAt: parseGroqDuration(h["x-ratelimit-reset-tokens"]),
      retryAfterSeconds: ra,
      replenishmentMode,
      limitResetCadence: null,
      limitResetAt: null,
    };
  }
}

function parseGroqDuration(v: string | undefined): string | null {
  if (!v) return null;
  const raw = v.trim().replace(/\s+/g, "");
  let totalMs = 0;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    totalMs = Number(raw) * 1000;
  } else {
    const parts = [...raw.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)];
    if (!parts.length || parts.map(part => part[0]).join("") !== raw) return null;
    const units: Record<string, number> = { ms: 1, h: 3600_000, m: 60_000, s: 1000 };
    for (const part of parts) totalMs += Number(part[1]) * units[part[2]];
  }
  const reset = Date.now() + totalMs;
  if (!Number.isFinite(reset) || Math.abs(reset) > 8.64e15) return null;
  return new Date(reset).toISOString();
}
