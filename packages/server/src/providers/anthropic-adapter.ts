import fetch from "node-fetch";
import type { ProviderAdapter, AuthTestResult, NormalizedGenerationResult } from "./provider-adapter.js";
import type { NormalizedModel, NormalizedProviderError } from "@ntk/shared";
import { providerHttpErrorMessage } from "@ntk/shared";

/**
 * Anthropic Models API (GET /v1/models) response shape, per the current
 * official documentation: https://platform.claude.com/docs/en/api/models/list
 *
 * Model objects expose `max_input_tokens` and `max_tokens`. Older fields
 * (`context_window`, `max_output_tokens`) no longer exist. Capability entries
 * are structured objects: `capabilities.<feature>.supported`.
 */
interface AnthropicCapabilitySupport {
  supported?: boolean;
}

interface AnthropicModel {
  id: string;
  type: string;
  display_name?: string;
  max_input_tokens?: number | null;
  max_tokens?: number | null;
  capabilities?: Record<string, AnthropicCapabilitySupport | undefined> | null;
}

interface AnthropicModelsResponse {
  data: AnthropicModel[];
  has_more: boolean;
  first_id: string | null;
  last_id: string | null;
}

/** Read capabilities.<feature>.supported; unknown/absent => null. */
function capabilitySupported(
  capabilities: AnthropicModel["capabilities"],
  feature: string,
): boolean | null {
  const entry = capabilities?.[feature];
  if (!entry || typeof entry.supported !== "boolean") return null;
  return entry.supported;
}

/**
 * Normalize a base URL for the Anthropic adapter. The adapter owns the /v1
 * prefix (it requests /v1/models and /v1/messages), so a base URL that already
 * ends with /v1 must have it stripped — otherwise every request would target
 * an invalid /v1/v1/... path.
 */
export function normalizeAnthropicBaseUrl(baseUrl: string): string {
  let normalized = baseUrl.trim().replace(/\/+$/, "");
  if (normalized.toLowerCase().endsWith("/v1")) {
    normalized = normalized.slice(0, -"/v1".length).replace(/\/+$/, "");
  }
  return normalized;
}

export class AnthropicAdapter implements ProviderAdapter {
  providerId = "anthropic";
  private apiKey: string;
  private baseUrl: string;

  constructor(apiKey: string, baseUrl: string = "https://api.anthropic.com") {
    this.apiKey = apiKey;
    this.baseUrl = normalizeAnthropicBaseUrl(baseUrl);
  }

  /** Read-only: the exact host origin this adapter sends the credential to. */
  get resolvedBaseUrl(): string {
    return this.baseUrl;
  }

  private get headers(): Record<string, string> {
    return {
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    };
  }

  async testAuthentication(): Promise<AuthTestResult> {
    try {
      const res = await fetch(`${this.baseUrl}/v1/models`, {
        method: "GET",
        headers: this.headers,
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return { ok: true };
      return { ok: false, error: providerHttpErrorMessage(res.status, await res.text()) };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  }

  async listModels(): Promise<{ models: NormalizedModel[]; error?: string }> {
    try {
      const allModels: AnthropicModel[] = [];
      let hasMore = true;
      let afterId: string | null | undefined;

      while (hasMore) {
        const url = new URL(`${this.baseUrl}/v1/models`);
        if (afterId) url.searchParams.set("after_id", afterId);
        url.searchParams.set("limit", "100");

        const res = await fetch(url.toString(), {
          method: "GET",
          headers: this.headers,
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          return { models: [], error: providerHttpErrorMessage(res.status, await res.text()) };
        }
        const data = (await res.json()) as AnthropicModelsResponse;
        allModels.push(...data.data);
        hasMore = data.has_more === true;
        const nextAfterId = data.last_id;
        // Guard against a provider bug where has_more stays true but the
        // cursor stops advancing.
        if (hasMore && (!nextAfterId || nextAfterId === afterId)) break;
        afterId = nextAfterId;
      }

      const models: NormalizedModel[] = allModels.map((m) => {
        // Normalize from current documented fields only.
        const contextLength = m.max_input_tokens ?? null;
        const maxOutputTokens = m.max_tokens ?? null;
        const supportsVision = capabilitySupported(m.capabilities, "image_input");
        const supportsStructuredOutput = capabilitySupported(m.capabilities, "structured_outputs");
        // The current documented capability set has no "tools" entry; the
        // Messages API accepts tool definitions but per-model tool support is
        // not reported, so this stays unknown rather than inferred.
        const supportsTools: boolean | null = null;

        return {
          id: m.id,
          providerId: this.providerId,
          apiKeyId: "",
          modelId: m.id,
          modelName: m.display_name ?? m.id,
          pricingClassification: "paid" as const,
          inputPricePerMillionTokens: null,
          outputPricePerMillionTokens: null,
          requestPrice: null,
          contextLength,
          maxOutputTokens,
          supportsText: true,
          supportsVision,
          supportsAudioInput: null,
          supportsAudioOutput: null,
          supportsTools,
          supportsEmbeddings: null,
          supportsImageGeneration: null,
          supportsStructuredOutput,
          endpointProtocol: "messages",
          available: true,
          lastCheckedAt: new Date().toISOString(),
          accessClassification: "listed_not_verified" as const,
          availabilitySource: "provider_catalog" as const,
        };
      });
      return { models };
    } catch (e: any) {
      return { models: [], error: e.message };
    }
  }

  async testModel(
    modelId: string,
    prompt: string = "Say hello in one sentence.",
    maxTokens: number = 50,
  ): Promise<NormalizedGenerationResult> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}/v1/messages`, {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify({
          model: modelId,
          max_tokens: maxTokens,
          messages: [{ role: "user", content: prompt }],
        }),
        signal: AbortSignal.timeout(30000),
      });
      const responseTimeMs = Date.now() - start;
      if (!res.ok) {
        return {
          ok: false,
          responseTimeMs,
          inputTokens: null,
          outputTokens: null,
          totalTokens: null,
          error: providerHttpErrorMessage(res.status, await res.text()),
        };
      }
      const data = (await res.json()) as any;
      const text = data.content?.map((c: any) => c.text).join("") || "";
      const usage = data.usage;
      return {
        ok: true,
        responseTimeMs,
        response: text,
        inputTokens: usage?.input_tokens ?? null,
        outputTokens: usage?.output_tokens ?? null,
        totalTokens:
          (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0),
      };
    } catch (e: any) {
      return {
        ok: false,
        responseTimeMs: Date.now() - start,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        error: e.message,
      };
    }
  }

  normalizeError(error: unknown): NormalizedProviderError {
    const msg = error instanceof Error ? error.message : String(error);
    const l = msg.toLowerCase();
    if (l.includes("401") || l.includes("403"))
      return { code: "auth_failed", message: msg, retryable: false };
    if (l.includes("429"))
      return {
        code: "rate_limited",
        message: msg,
        httpStatus: 429,
        retryable: true,
      };
    if (l.includes("529"))
      return {
        code: "provider_down",
        message: msg,
        httpStatus: 529,
        retryable: true,
      };
    return { code: "unknown", message: msg, retryable: false };
  }
}
