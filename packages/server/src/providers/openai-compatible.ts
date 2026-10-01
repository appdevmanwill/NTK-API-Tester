import fetch from "node-fetch";
import type { ProviderAdapter, AuthTestResult, NormalizedGenerationResult, GenerationOptions } from "./provider-adapter.js";
import type { NormalizedModel, NormalizedProviderError, NormalizedQuotaInfo } from "@ntk/shared";
import { classifyPricing, normalizePricing, providerHttpErrorMessage } from "@ntk/shared";

export interface OpenAICompatibleConfig {
  providerId?: string;
  baseUrl: string;
  apiKey: string;
  modelsEndpoint?: string;
  chatEndpoint?: string;
  headers?: Record<string, string>;
  authHeader?: string;
  authPrefix?: string;
  defaultModel?: string;
  timeoutMs?: number;
}

export class OpenAICompatibleAdapter implements ProviderAdapter {
  providerId: string = "unknown";
  protected config: OpenAICompatibleConfig;
  protected lastResponseHeaders: Record<string, string> = {};
  protected lastResponseStatus: number | null = null;

  constructor(config: OpenAICompatibleConfig) {
    if (config.providerId) this.providerId = config.providerId;
    this.config = {
      modelsEndpoint: "/models",
      chatEndpoint: "/chat/completions",
      authHeader: "Authorization",
      authPrefix: "Bearer ",
      defaultModel: "gpt-3.5-turbo",
      timeoutMs: 30000,
      ...config,
    };
  }

  protected get url() {
    return this.config.baseUrl.replace(/\/$/, "");
  }

  /** Read-only: the exact base URL this adapter sends the credential to. */
  get resolvedBaseUrl(): string {
    return this.url;
  }

  protected get authHeaders(): Record<string, string> {
    return {
      [this.config.authHeader!]: `${this.config.authPrefix}${this.config.apiKey}`,
    };
  }

  async testAuthentication(): Promise<AuthTestResult> {
    return this.testAuth();
  }

  async testAuth(): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`${this.url}${this.config.modelsEndpoint}`, {
        headers: { ...this.authHeaders, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(this.config.timeoutMs!),
      });
      if (res.ok) return { ok: true };
      return { ok: false, error: providerHttpErrorMessage(res.status, await res.text()) };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  }

  async listModels(): Promise<{ models: NormalizedModel[]; error?: string }> {
    try {
      const res = await fetch(`${this.url}${this.config.modelsEndpoint}`, {
        headers: { ...this.authHeaders, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(this.config.timeoutMs!),
      });
      if (!res.ok) {
        return { models: [], error: providerHttpErrorMessage(res.status, await res.text()) };
      }
      const data = (await res.json()) as any;
      const rawModels = data.data || data.models || data;
      if (!Array.isArray(rawModels)) return { models: [] };

const models: NormalizedModel[] = rawModels.map((m: any) => {
        const pc = classifyPricing(m);
        const pricing = normalizePricing(m);
        // Use null for unknown capabilities - do not fabricate false negatives.
        // A bare /models listing does not prove that a model is text/chat
        // capable (it may be embeddings- or audio-only), so supportsText also
        // defaults to null unless provider metadata proves it.
        const supportsText = m.supports_text ?? m.capabilities?.text ?? null;
        const supportsVision = m.supports_vision ?? m.capabilities?.vision ?? null;
        const supportsTools = m.supports_tools ?? m.capabilities?.tools ?? null;
        const supportsStructuredOutput = m.supports_structured_output ?? m.capabilities?.structured_output ?? null;
        const supportsAudioInput = m.supports_audio_input ?? m.capabilities?.audio_input ?? null;
        const supportsAudioOutput = m.supports_audio_output ?? m.capabilities?.audio_output ?? null;
        const supportsEmbeddings = m.supports_embeddings ?? m.capabilities?.embeddings ?? null;
        const supportsImageGeneration = m.supports_image_generation ?? m.capabilities?.image_generation ?? null;
        return this.normalizeProviderModel(m, {
          id: m.id, providerId: this.providerId, apiKeyId: "",
          modelId: m.id, modelName: m.name || m.id,
          pricingClassification: pc,
          inputPricePerMillionTokens: pricing.inputPerMillion,
          outputPricePerMillionTokens: pricing.outputPerMillion,
          requestPrice: null,
          contextLength: m.context_length || m.contextLength || null,
          maxOutputTokens: m.max_output_tokens || m.maxOutputTokens || null,
          supportsText,
          supportsVision,
          supportsAudioInput,
          supportsAudioOutput,
          supportsTools,
          supportsEmbeddings,
          supportsImageGeneration,
          supportsStructuredOutput,
          endpointProtocol: "chat_completions",
          available: true, lastCheckedAt: new Date().toISOString(),
          accessClassification: "listed_not_verified" as const,
          availabilitySource: "provider_catalog" as const,
        });
      });
      return { models };
    } catch (e: any) {
      return { models: [], error: e.message };
    }
  }

  /** Provider-specific metadata without changing the generic adapter contract. */
  protected normalizeProviderModel(_raw: any, model: NormalizedModel): NormalizedModel {
    return model;
  }

  protected generationBody(modelId: string, prompt: string, maxTokens: number, _options?: GenerationOptions): Record<string, unknown> {
    return { model: modelId, messages: [{ role: "user", content: prompt }], max_tokens: maxTokens };
  }

  protected normalizeGenerationMetadata(_data: unknown): Partial<NormalizedGenerationResult> { return {}; }

  async testModel(modelId: string, prompt: string = "Say hello in one sentence.", maxTokens: number = 50, options?: GenerationOptions): Promise<NormalizedGenerationResult> {
    const start = Date.now();
    // An adapter may be reused; a failed fetch must not reuse old diagnostics.
    this.lastResponseHeaders = {};
    this.lastResponseStatus = null;
    try {
      const res = await fetch(`${this.url}${this.config.chatEndpoint}`, {
        method: "POST",
        headers: { ...this.authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(this.generationBody(modelId, prompt, maxTokens, options)),
        signal: AbortSignal.timeout(this.config.timeoutMs!),
      });
      const responseTimeMs = Date.now() - start;
      this.lastResponseStatus = res.status;
      this.lastResponseHeaders = {};
      res.headers.forEach((value, key) => { this.lastResponseHeaders[key.toLowerCase()] = value; });
      if (!res.ok) {
        return { ok: false, responseTimeMs, inputTokens: null, outputTokens: null, totalTokens: null, error: providerHttpErrorMessage(res.status, await res.text()) };
      }
      const data = (await res.json()) as any;
      const choice = data.choices?.[0];
      const usage = data.usage;
      return {
        ok: true, responseTimeMs, response: choice?.message?.content || "",
        inputTokens: usage?.prompt_tokens ?? null,
        outputTokens: usage?.completion_tokens ?? null,
        totalTokens: usage?.total_tokens ?? null,
        quota: this.getQuotaFromHeaders(),
        ...this.normalizeGenerationMetadata(data),
      };
    } catch (e: any) {
      return { ok: false, responseTimeMs: Date.now() - start, inputTokens: null, outputTokens: null, totalTokens: null, error: e.message };
    }
  }

  async getQuota(): Promise<NormalizedQuotaInfo | null> {
    return this.getQuotaFromHeaders();
  }

  protected getQuotaFromHeaders(): NormalizedQuotaInfo | null {
    const h = this.lastResponseHeaders;
    const hasAny = Object.keys(h).some(k => k.includes("ratelimit") || k.includes("retry"));
    if (!hasAny) return null;
    return {
      requestsRemaining: this.pInt(h["x-ratelimit-remaining-requests"]),
      requestsLimit: this.pInt(h["x-ratelimit-limit-requests"]),
      tokensRemaining: null, tokensLimit: null,
      creditsRemaining: null, currency: null,
      requestResetAt: this.pReset(h["x-ratelimit-reset-requests"]),
      tokenResetAt: null,
      retryAfterSeconds: this.pInt(h["retry-after"]),
      replenishmentMode: "unknown",
      limitResetCadence: null,
      limitResetAt: null,
    };
  }

  normalizeError(error: unknown): NormalizedProviderError {
    const msg = error instanceof Error ? error.message : String(error);
    const l = msg.toLowerCase();
    if (l.includes("401") || l.includes("403") || l.includes("unauthorized")) return { code: "auth_failed", message: msg, retryable: false };
    if (l.includes("429") || l.includes("rate limit")) return { code: "rate_limited", message: msg, httpStatus: 429, retryable: true };
    if (l.includes("timeout")) return { code: "timeout", message: msg, retryable: true };
    return { code: "unknown", message: msg, retryable: false };
  }

  protected pInt(v: string | undefined): number | null { if (!v) return null; const n = parseInt(v, 10); return isNaN(n) ? null : n; }
  protected pReset(v: string | undefined): string | null {
    if (!v) return null; const n = parseInt(v, 10); if (isNaN(n)) return null;
    if (n < 86400) return new Date(Date.now() + n * 1000).toISOString();
    if (n > 1000000000) return new Date(n * 1000).toISOString();
    return null;
  }
}
