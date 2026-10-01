import { GeminiAdapter } from './gemini-adapter.js';
import { OpenAICompatibleAdapter } from "./openai-compatible.js";
import { AnthropicAdapter } from "./anthropic-adapter.js";
import { GroqAdapter } from "./groq-adapter.js";
import { OpenRouterAdapter } from "./openrouter-adapter.js";
import { OpenCodeZenAdapter } from "./opencode-zen-adapter.js";
import { decryptApiKey } from "../encryption.js";
import { db, apiKeys, eq } from "@ntk/db";
import { PROVIDER_REGISTRY } from "@ntk/shared";
import type { ProviderAdapter } from "./provider-adapter.js";
import { resolveProviderBaseUrl } from "./endpoint-policy.js";

interface ProviderConfig {
  baseUrl?: string;
  authHeader?: string;
  authPrefix?: string;
  modelsEndpoint?: string;
  chatEndpoint?: string;
  headers?: Record<string, string>;
  adapter?: string;
}

/**
 * Canonical endpoint registry for the server's adapters. Anthropic's entry is
 * the bare origin — the AnthropicAdapter owns the /v1 prefix (see
 * normalizeAnthropicBaseUrl), so it must NOT be doubled here.
 */
const PROVIDER_CONFIGS: Record<string, ProviderConfig> = {
  openai: { baseUrl: "https://api.openai.com/v1" },
  "google-gemini": { baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  anthropic: { baseUrl: "https://api.anthropic.com", adapter: "anthropic" },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    headers: { "HTTP-Referer": "https://ntk-api-tester.local", "X-Title": "NTK API Tester" },
  },
  "opencode-zen": { baseUrl: "https://opencode.ai/zen/v1", adapter: "opencode-zen" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", adapter: "groq" },
  xai: { baseUrl: "https://api.x.ai/v1" },
  cerebras: { baseUrl: "https://api.cerebras.ai/v1" },
  nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1" },
  mistral: { baseUrl: "https://api.mistral.ai/v1" },
  deepseek: { baseUrl: "https://api.deepseek.com/v1" },
  together: { baseUrl: "https://api.together.xyz/v1" },
  fireworks: { baseUrl: "https://api.fireworks.ai/inference/v1" },
  deepinfra: { baseUrl: "https://api.deepinfra.com/v1/openai" },
  huggingface: { baseUrl: "https://api-inference.huggingface.co/v1" },
  perplexity: { baseUrl: "https://api.perplexity.ai" },
  moonshot: { baseUrl: "https://api.moonshot.cn/v1" },
  zai: { baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
  siliconflow: { baseUrl: "https://api.siliconflow.cn/v1" },
};

/**
 * Create the provider adapter for a stored API key.
 *
 * Security invariants enforced here:
 * 1. Support-level truthfulness — catalog_only providers never receive an
 *    adapter (their credentials are never sent anywhere); requires_configuration
 *    providers only run when a real, implemented configuration exists; a
 *    provider marked isOpenAICompatible === false never falls through to the
 *    OpenAI-compatible adapter.
 * 2. Credential endpoint control — the decrypted key only goes to the
 *    canonical registered endpoint, except for providers whose endpoint is
 *    legitimately user-configured (custom-openai, azure-openai) with validated
 *    URLs. See endpoint-policy.ts.
 */
export function createAdapter(providerId: string, apiKeyId: string, customBaseUrl?: string): ProviderAdapter {
  const row = db.select().from(apiKeys).where(eq(apiKeys.id, apiKeyId)).get();
  if (!row) throw new Error("API key not found");

  const registryEntry = PROVIDER_REGISTRY.find((provider) => provider.id === providerId);
  if (!registryEntry || !registryEntry.enabled) {
    throw new Error(`Provider ${providerId} is not enabled`);
  }

  gateBySupportLevel(providerId, registryEntry.isOpenAICompatible, registryEntry.supportLevel);

  const decryptedKey = decryptApiKey(row.encryptedKey);
  const config = PROVIDER_CONFIGS[providerId] || {};
  const canonicalBaseUrl = config.baseUrl || registryEntry.defaultBaseUrl || undefined;

  // Endpoint policy: fixed-endpoint providers always use their canonical
  // endpoint; only custom-openai / azure-openai honor a user-supplied URL
  // (after validation). Throws for invalid or missing required URLs.
  const { baseUrl } = resolveProviderBaseUrl(providerId, customBaseUrl, canonicalBaseUrl);

  if (providerId === "google-gemini") return new GeminiAdapter(decryptedKey, baseUrl);
  if (providerId === "anthropic") {
    return new AnthropicAdapter(decryptedKey, baseUrl || "https://api.anthropic.com");
  }
  if (providerId === "groq") {
    return new GroqAdapter({ baseUrl: baseUrl!, apiKey: decryptedKey, headers: config.headers });
  }
  if (providerId === "openrouter") {
    return new OpenRouterAdapter({ baseUrl: baseUrl!, apiKey: decryptedKey, headers: config.headers });
  }
  if (providerId === "opencode-zen") {
    return new OpenCodeZenAdapter(decryptedKey, baseUrl);
  }

  if (!registryEntry.isOpenAICompatible) {
    // Defense in depth: gateBySupportLevel should have caught this already.
    throw new Error(`Provider protocol is not implemented for ${providerId} (not OpenAI-compatible; no native adapter)`);
  }

  if (!baseUrl) throw new Error(`Provider ${providerId} requires a base URL`);
  return new OpenAICompatibleAdapter({
    providerId,
    baseUrl,
    apiKey: decryptedKey,
    authHeader: config.authHeader,
    authPrefix: config.authPrefix,
    modelsEndpoint: config.modelsEndpoint,
    chatEndpoint: config.chatEndpoint,
    headers: config.headers,
  });
}

/**
 * Truthful support-level gating. Throws (never silently degrades) when a
 * provider cannot be executed, so credentials are never sent on an assumed
 * protocol.
 */
function gateBySupportLevel(
  providerId: string,
  isOpenAICompatible: boolean,
  supportLevel: string,
): void {
  switch (supportLevel) {
    case "native_adapter":
    case "openai_compatible_verified":
      return;
    case "unverified_openai_compatible": {
      if (!isOpenAICompatible) {
        throw new Error(
          `Provider ${providerId} is registered as unverified OpenAI-compatible but is not OpenAI-compatible; refusing to send credentials with an assumed protocol`,
        );
      }
      // Experimental path: executable, but the UI must label it UNVERIFIED.
      return;
    }
    case "requires_configuration": {
      // azure-openai is the one implemented case: an OpenAI-compatible
      // deployment whose per-account base URL must be configured.
      if (providerId === "azure-openai" && isOpenAICompatible) return;
      throw new Error(
        `Provider ${providerId} requires configuration that is not implemented yet; no generic adapter will be used and its credentials are never sent`,
      );
    }
    case "catalog_only":
    default:
      throw new Error(
        `Provider protocol is not implemented for ${providerId} (catalog-only); its credentials are never sent anywhere`,
      );
  }
}
