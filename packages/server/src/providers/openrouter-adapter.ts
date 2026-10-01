import fetch from 'node-fetch';
import { OpenAICompatibleAdapter, type OpenAICompatibleConfig } from './openai-compatible.js';
import type { AuthTestResult, GenerationOptions, NormalizedGenerationResult } from './provider-adapter.js';
import type { NormalizedModel, NormalizedQuotaInfo, NormalizedProviderError, OpenRouterKeyData } from '@ntk/shared';
import { normalizeOpenRouterKeyData, providerHttpErrorMessage } from '@ntk/shared';

function price(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export class OpenRouterAdapter extends OpenAICompatibleAdapter {
  providerId = 'openrouter';
  private cachedKeyData: OpenRouterKeyData | null = null;
  private keyInfoAttempted = false;
  private keyInfoError = 'Provider key metadata unavailable';

  constructor(config: OpenAICompatibleConfig) {
    super({ ...config, baseUrl: 'https://openrouter.ai/api/v1' });
  }

  /** One current-key read per adapter instance; never retain the raw response. */
  async fetchKeyInfo(): Promise<OpenRouterKeyData | null> {
    if (this.keyInfoAttempted) return this.cachedKeyData;
    this.keyInfoAttempted = true;
    try {
      const res = await fetch(this.url + '/key', { headers: this.authHeaders, signal: AbortSignal.timeout(this.config.timeoutMs!) });
      if (!res.ok) {
        this.keyInfoError = providerHttpErrorMessage(res.status, await res.text());
        return null;
      }
      const body = await res.json() as { data?: unknown };
      this.cachedKeyData = normalizeOpenRouterKeyData(body.data);
      return this.cachedKeyData;
    } catch {
      this.keyInfoError = 'Provider key metadata request failed';
      return null;
    }
  }

  override async testAuthentication(): Promise<AuthTestResult> {
    return await this.fetchKeyInfo() ? { ok: true } : { ok: false, error: this.keyInfoError };
  }

  override async testAuth(): Promise<AuthTestResult> { return this.testAuthentication(); }

  async getKeyData(): Promise<OpenRouterKeyData | null> { return this.fetchKeyInfo(); }

  override async getQuota(): Promise<NormalizedQuotaInfo | null> {
    const header = this.getQuotaFromHeaders();
    const data = await this.fetchKeyInfo();
    if (!data) return header;
    const daily = data.free_model_daily_requests;
    // A response window is indivisible: never fill missing immediate fields
    // with daily values. A headerless 429 has an unknown immediate window.
    const immediate = header !== null || this.lastResponseStatus === 429;
    const midnight = !immediate && daily ? new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString() : null;
    const credits = data.limit != null && data.limit_remaining != null ? data.limit_remaining : null;
    return {
      requestsRemaining: immediate ? header?.requestsRemaining ?? null : daily?.remaining ?? null,
      requestsLimit: immediate ? header?.requestsLimit ?? null : daily?.limit ?? null,
      tokensRemaining: null, tokensLimit: null,
      creditsRemaining: credits, currency: credits === null ? null : 'USD',
      requestResetAt: immediate ? header?.requestResetAt ?? null : midnight,
      tokenResetAt: null, retryAfterSeconds: header?.retryAfterSeconds ?? null,
      replenishmentMode: immediate ? 'unknown' : daily ? 'fixed_reset' : 'unknown',
      // Monetary cap cadence is independent of the daily free-request counter.
      limitResetCadence: data.limit_reset ?? null, limitResetAt: null,
    };
  }

  protected override generationBody(modelId: string, prompt: string, maxTokens: number, options?: GenerationOptions): Record<string, unknown> {
    const body = super.generationBody(modelId, prompt, maxTokens);
    if (options?.zeroCostOnly) {
      body.reasoning = { enabled: false, exclude: true };
      body.plugins = [];
      // Official provider-selection docs document all three caps. Fallbacks
      // remain within this one model; no `models` array is sent.
      body.provider = { max_price: { prompt: 0, completion: 0, request: 0 }, allow_fallbacks: true };
    }
    return body;
  }

  protected override normalizeGenerationMetadata(raw: unknown): Partial<NormalizedGenerationResult> {
    const data = raw as { model?: unknown; usage?: { cost?: unknown } };
    const model = typeof data.model === 'string' && /^[a-zA-Z0-9_./:@+-]{1,200}$/.test(data.model) && !data.model.startsWith('sk-') ? data.model : null;
    return { actualModelId: model, providerReportedCost: typeof data.usage?.cost === 'number' ? price(data.usage.cost) : null };
  }

  override async listModels(): Promise<{ models: NormalizedModel[]; error?: string }> {
    try {
      const res = await fetch(this.url + '/models', { headers: this.authHeaders, signal: AbortSignal.timeout(this.config.timeoutMs!) });
      if (!res.ok) return { models: [], error: providerHttpErrorMessage(res.status, await res.text()) };
      const body = await res.json() as { data?: unknown };
      if (!Array.isArray(body.data)) return { models: [], error: 'Provider catalog shape unavailable' };
      const inventory = new Map<string, NormalizedModel>();
      for (const raw of body.data) {
        const m = raw as any;
        if (typeof m?.id !== 'string' || !m.id) continue;
        const input = price(m.pricing?.prompt), output = price(m.pricing?.completion), request = price(m.pricing?.request);
        // Both token prices must be present. Never infer price from tier or ID.
        const pc = input === null || output === null ? 'unknown' : input > 0 || output > 0 || (request ?? 0) > 0 ? 'paid' : 'free';
        const inputModalities = m.architecture?.input_modalities;
        const outputModalities = m.architecture?.output_modalities;
        const modality = (list: unknown, name: string): boolean | null => Array.isArray(list) ? list.includes(name) : null;
        const parameter = (name: string): boolean | null => Array.isArray(m.supported_parameters) ? m.supported_parameters.includes(name) : null;
        const textIn = modality(inputModalities, 'text'), textOut = modality(outputModalities, 'text');
        inventory.set(m.id, {
          id: m.id, providerId: this.providerId, apiKeyId: '', modelId: m.id, modelName: m.name || m.id,
          pricingClassification: pc, inputPricePerMillionTokens: input === null ? null : input * 1_000_000,
          outputPricePerMillionTokens: output === null ? null : output * 1_000_000, requestPrice: request,
          contextLength: m.context_length ?? null, maxOutputTokens: m.top_provider?.max_completion_tokens ?? null,
          supportsText: textIn === false || textOut === false ? false : textIn === true && textOut === true ? true : null,
          supportsVision: modality(inputModalities, 'image'), supportsAudioInput: modality(inputModalities, 'audio'),
          supportsAudioOutput: modality(outputModalities, 'audio'), supportsTools: parameter('tools'), supportsEmbeddings: null,
          supportsImageGeneration: modality(outputModalities, 'image'), supportsStructuredOutput: parameter('structured_outputs') ?? parameter('response_format'),
          endpointProtocol: textOut === false ? null : 'chat_completions', available: true, lastCheckedAt: new Date().toISOString(),
          accessClassification: 'listed_not_verified', availabilitySource: 'provider_catalog',
        });
      }
      return { models: [...inventory.values()] };
    } catch { return { models: [], error: 'Provider catalog request failed' }; }
  }

  override getQuotaFromHeaders(): NormalizedQuotaInfo | null {
    const headers = this.safeRateLimitHeaders();
    if (!Object.keys(headers).length) return null;
    const reset = headers['x-ratelimit-reset'] ?? headers['x-ratelimit-reset-requests'];
    // Interpret explicit Unix timestamps only. An ambiguous relative number,
    // Retry-After alone, or missing reset never manufactures a reset instant.
    const millis = reset === undefined || reset < 1_000_000_000 ? null : reset >= 1_000_000_000_000 ? reset : reset * 1000;
    const instant = millis === null ? null : new Date(millis);
    return {
      requestsRemaining: headers['x-ratelimit-remaining'] ?? headers['x-ratelimit-remaining-requests'] ?? null,
      requestsLimit: headers['x-ratelimit-limit'] ?? headers['x-ratelimit-limit-requests'] ?? null,
      requestResetAt: instant && Number.isFinite(instant.getTime()) ? instant.toISOString() : null,
      retryAfterSeconds: headers['retry-after'] ?? null,
      tokensRemaining: null, tokensLimit: null, creditsRemaining: null, currency: null,
      tokenResetAt: null, replenishmentMode: 'unknown', limitResetCadence: null, limitResetAt: null,
    };
  }

  private safeRateLimitHeaders(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const name of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset',
      'x-ratelimit-limit-requests', 'x-ratelimit-remaining-requests', 'x-ratelimit-reset-requests', 'retry-after']) {
      const value = this.lastResponseHeaders[name]?.trim();
      if (!value || !/^\d+$/.test(value)) continue;
      const number = Number(value);
      if (Number.isSafeInteger(number) && number >= 0) result[name] = number;
    }
    return result;
  }

  override normalizeError(error: unknown): NormalizedProviderError {
    const normalized = super.normalizeError(error);
    const retry = this.getQuotaFromHeaders()?.retryAfterSeconds;
    return retry == null ? normalized : { ...normalized, retryAfterSeconds: retry };
  }

  override async testModel(modelId: string, prompt?: string, maxTokens?: number, options?: GenerationOptions): Promise<NormalizedGenerationResult> {
    const result = await super.testModel(modelId, prompt, maxTokens, options);
    if (result.ok) return result;
    const error = this.normalizeError(result.error ?? 'Generation failed');
    return { ...result, diagnostics: {
      httpStatus: this.lastResponseStatus, errorCode: error.code, retryable: error.retryable,
      retryAfterSeconds: this.getQuotaFromHeaders()?.retryAfterSeconds ?? null,
      rateLimitHeaders: this.safeRateLimitHeaders(),
      requestResetAt: this.getQuotaFromHeaders()?.requestResetAt ?? null,
      responseTimeMs: result.responseTimeMs,
    } };
  }
}
