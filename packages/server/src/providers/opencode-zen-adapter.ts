import fetch from "node-fetch";
import type { ProviderAdapter, AuthTestResult, NormalizedGenerationResult, GenerationOptions } from "./provider-adapter.js";
import type { NormalizedModel, NormalizedProviderError } from "@ntk/shared";
import { classifyPricing, normalizePricing, providerHttpErrorMessage } from "@ntk/shared";
import {
  getZenModelMeta,
  getZenModelProtocol,
  type ZenEndpointProtocol,
} from "./zen-model-metadata.js";

/** Protocols the adapter can faithfully drive with a free-text prompt. */
const GENERATION_ENDPOINT_PATHS: Partial<Record<Exclude<ZenEndpointProtocol, "unknown">, string>> = {
  responses: "/responses",
  messages: "/messages",
  chat_completions: "/chat/completions",
};

export class OpenCodeZenAdapter implements ProviderAdapter {
  providerId = "opencode-zen";
  private apiKey: string;
  private baseUrl: string;

  constructor(apiKey: string, baseUrl: string = "https://opencode.ai/zen/v1") {
    this.apiKey = apiKey;
    let normalized = baseUrl.replace(/\/+$/, "");
    if (!normalized.endsWith("/zen/v1")) {
      if (normalized.endsWith("/zen")) {
        normalized = normalized + "/v1";
      } else {
        normalized = normalized + "/zen/v1";
      }
    }
    this.baseUrl = normalized;
  }

  private get headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  private endpoint(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  async testAuthentication(): Promise<AuthTestResult> {
    try {
      const res = await fetch(this.endpoint("/models"), {
        headers: this.headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return { ok: true };
      return { ok: false, error: providerHttpErrorMessage(res.status, await res.text()) };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  }

  async listModels(): Promise<{ models: NormalizedModel[]; error?: string }> {
    try {
      const res = await fetch(this.endpoint("/models"), {
        headers: this.headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        return { models: [], error: providerHttpErrorMessage(res.status, await res.text()) };
      }

      const data = (await res.json()) as any;
      const raw = data.data ?? data.models ?? data;
      if (!Array.isArray(raw)) return { models: [] };

      const models: NormalizedModel[] = raw.map((m: any) => {
        const meta = getZenModelMeta(m.id);
        const pc = meta?.pricingClassification ?? classifyPricing(m);

        let inputPricePerMillion: number | null = null;
        let outputPricePerMillion: number | null = null;

        if (meta?.inputPricePerMillionTokens !== undefined) {
          inputPricePerMillion = meta.inputPricePerMillionTokens;
        } else {
          const pricing = normalizePricing(m);
          inputPricePerMillion = pricing.inputPerMillion;
        }

        if (meta?.outputPricePerMillionTokens !== undefined) {
          outputPricePerMillion = meta.outputPricePerMillionTokens;
        } else {
          const pricing = normalizePricing(m);
          outputPricePerMillion = pricing.outputPerMillion;
        }

        let endpointProtocol: string;
        let accessClassification: NormalizedModel["accessClassification"];
        let available: boolean;

        if (meta) {
          endpointProtocol = meta.endpointProtocol;
          available = meta.endpointProtocol !== "unknown";
          accessClassification = "listed_not_verified";
        } else {
          endpointProtocol = "unknown";
          available = false;
          accessClassification = "unknown";
        }

        return {
          id: m.id,
          providerId: this.providerId,
          apiKeyId: "",
          modelId: m.id,
          modelName: m.name || m.id,
          pricingClassification: pc,
          inputPricePerMillionTokens: inputPricePerMillion,
          outputPricePerMillionTokens: outputPricePerMillion,
          requestPrice: null,
          contextLength: m.context_length ?? m.contextLength ?? meta?.contextLength ?? null,
          maxOutputTokens: m.max_output_tokens ?? m.maxOutputTokens ?? meta?.maxOutputTokens ?? null,
          // Tri-state: absent metadata means unknown (null), never false.
          supportsText: meta?.supportsText ?? null,
          supportsVision: meta?.supportsVision ?? null,
          supportsAudioInput: null,
          supportsAudioOutput: null,
          supportsTools: meta?.supportsTools ?? null,
          supportsEmbeddings: null,
          supportsImageGeneration: null,
          supportsStructuredOutput: meta?.supportsStructuredOutput ?? null,
          endpointProtocol,
          available,
          lastCheckedAt: new Date().toISOString(),
          accessClassification,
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
    options?: GenerationOptions,
  ): Promise<NormalizedGenerationResult> {
    const start = Date.now();

    const meta = getZenModelMeta(modelId);
    if (options?.zeroCostOnly && (meta?.pricingClassification !== 'free' || meta.inputPricePerMillionTokens !== 0 || meta.outputPricePerMillionTokens !== 0)) {
      return { ok: false, responseTimeMs: 0, inputTokens: null, outputTokens: null, totalTokens: null, error: 'NO SUITABLE ZERO-COST MODEL AVAILABLE' };
    }
    const protocol = getZenModelProtocol(modelId);
    if (protocol === "unknown") {
      return {
        ok: false,
        responseTimeMs: Date.now() - start,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        error: `Protocol not yet verified for model "${modelId}". Add it to zen-model-metadata.ts with a verified endpointProtocol.`,
      };
    }

    if (protocol === "systemone" || protocol === "google") {
      const reason = protocol === "systemone"
        ? "SystemOne models evaluate a state against typed questions; a generic text prompt cannot represent that request. Use the provider's SystemOne endpoint directly."
        : "This model is served over a Google-style endpoint whose request shape the generic test cannot represent.";
      return {
        ok: false,
        responseTimeMs: Date.now() - start,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        error: `Generic model testing is not currently supported for "${modelId}" (protocol: ${protocol}). ${reason}`,
      };
    }

    const endpointPath = GENERATION_ENDPOINT_PATHS[protocol]!;
    const url = this.endpoint(endpointPath);

    try {
      const body = this.buildRequestBody(protocol, modelId, prompt, maxTokens);
      const res = await fetch(url, {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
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
      return this.parseResponse(protocol, data, responseTimeMs);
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
      return { code: "rate_limited", message: msg, httpStatus: 429, retryable: true };
    return { code: "unknown", message: msg, retryable: false };
  }

  private buildRequestBody(
    protocol: "responses" | "messages" | "chat_completions",
    modelId: string,
    prompt: string,
    maxTokens: number,
  ): Record<string, unknown> {
    const input = [{ role: "user", content: prompt }];

    switch (protocol) {
      case "responses":
        return {
          model: modelId,
          input,
          max_output_tokens: maxTokens,
        };
      case "messages":
        return {
          model: modelId,
          messages: input,
          max_tokens: maxTokens,
        };
      case "chat_completions":
        return {
          model: modelId,
          messages: input,
          max_tokens: maxTokens,
        };
    }
  }

  private parseResponse(
    protocol: "responses" | "messages" | "chat_completions",
    data: any,
    responseTimeMs: number,
  ): NormalizedGenerationResult {
    let text = "";
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    let totalTokens: number | null = null;

    switch (protocol) {
      case "responses": {
        const output = data.output ?? [];
        const textParts: string[] = [];
        for (const part of output) {
          if (part.type === "message" && Array.isArray(part.content)) {
            for (const seg of part.content) {
              if (seg.type === "output_text" && seg.text) textParts.push(seg.text);
            }
          }
        }
        text = textParts.join("");
        const usage = data.usage ?? {};
        inputTokens = usage.input_tokens ?? null;
        outputTokens = usage.output_tokens ?? null;
        totalTokens =
          inputTokens != null && outputTokens != null
            ? inputTokens + outputTokens
            : null;
        break;
      }
      case "messages": {
        const content = data.content ?? [];
        const textParts: string[] = [];
        for (const block of content) {
          if (block.type === "text" && block.text) textParts.push(block.text);
        }
        text = textParts.join("");
        const usage = data.usage ?? {};
        inputTokens = usage.input_tokens ?? null;
        outputTokens = usage.output_tokens ?? null;
        totalTokens =
          inputTokens != null && outputTokens != null
            ? inputTokens + outputTokens
            : null;
        break;
      }
      case "chat_completions": {
        text = data.choices?.[0]?.message?.content ?? "";
        const usage = data.usage ?? {};
        inputTokens = usage.prompt_tokens ?? usage.input_tokens ?? null;
        outputTokens =
          usage.completion_tokens ?? usage.output_tokens ?? null;
        totalTokens = usage.total_tokens ?? null;
        break;
      }
    }

    return {
      ok: true,
      responseTimeMs,
      response: text,
      inputTokens,
      outputTokens,
      totalTokens,
    };
  }
}
