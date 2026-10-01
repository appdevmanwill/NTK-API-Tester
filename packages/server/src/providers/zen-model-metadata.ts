/**
 * Hard-coded metadata for OpenCode Zen models, verified against the official
 * documentation at https://opencode.ai/docs/zen (verified 2026-09-22).
 *
 * Rules:
 * - Never guess protocol or pricing. Models absent from this map normalize to
 *   endpointProtocol "unknown" and pricingClassification "unknown".
 * - Capabilities follow tri-state semantics: true = verified supported,
 *     false = verified unsupported, undefined/null = unknown.
 * - SystemOne models (Jev) are structured-decision models, not text chat
 *   models; the generic Test Model prompt cannot represent their semantics.
 * - Gemini models are served over a Google-style endpoint, which the generic
 *   Test Model prompt also cannot represent today.
 */

export type ZenEndpointProtocol =
  | "responses"
  | "messages"
  | "chat_completions"
  | "google"
  | "systemone"
  | "unknown";

export interface ZenModelMeta {
  endpointProtocol: ZenEndpointProtocol;
  free: boolean;
  contextLength?: number;
  maxOutputTokens?: number;
  supportsVision?: boolean;
  supportsTools?: boolean;
  supportsText?: boolean;
  supportsStructuredOutput?: boolean;
  pricingClassification: "free" | "paid" | "unknown";
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
  verifiedAt: string;
  sourceUrl: string;
}

const VERIFIED_AT = "2026-09-22";
const SOURCE_URL = "https://opencode.ai/docs/zen";

function meta(
  protocol: ZenEndpointProtocol,
  free: boolean,
  input: number | null,
  output: number | null,
  capabilities: Pick<ZenModelMeta, "supportsText" | "supportsVision" | "supportsTools" | "supportsStructuredOutput"> = {},
): ZenModelMeta {
  return {
    endpointProtocol: protocol,
    free,
    pricingClassification: free ? "free" : "paid",
    inputPricePerMillionTokens: input,
    outputPricePerMillionTokens: output,
    verifiedAt: VERIFIED_AT,
    sourceUrl: SOURCE_URL,
    ...capabilities,
  };
}

/** SystemOne models evaluate typed questions against a state; they are not text generators. */
const systemoneMeta = (free: boolean): ZenModelMeta =>
  meta("systemone", free, free ? 0 : 0.042, free ? 0 : 0, {
    supportsText: false,
    supportsStructuredOutput: true,
  });

const ZEN_MODELS: Record<string, ZenModelMeta> = {
  // Responses API
  "gpt-6-astra": meta("responses", false, 10, 50),
  "gpt-5.6-sol": meta("responses", false, 4, 20),
  "gpt-5.6-terra": meta("responses", false, 2, 12),
  "gpt-5.6-luna": meta("responses", false, 0.2, 1.2),
  "gpt-5.5": meta("responses", false, 5, 30),
  "gpt-5.5-pro": meta("responses", false, 30, 180),
  "gpt-5.4": meta("responses", false, 2.5, 15),
  "gpt-5.4-pro": meta("responses", false, 30, 180),
  "gpt-5.4-mini": meta("responses", false, 0.75, 4.5),
  "gpt-5.4-nano": meta("responses", false, 0.2, 1.25),
  "gpt-5.3-codex": meta("responses", false, 1.75, 14),
  "gpt-5.3-codex-spark": meta("responses", false, 1.75, 14),
  "gpt-5.2": meta("responses", false, 1.75, 14),
  "gpt-5.2-codex": meta("responses", false, 1.75, 14),
  "gpt-5.1": meta("responses", false, 1.07, 8.5),
  "gpt-5.1-codex": meta("responses", false, 1.07, 8.5),
  "gpt-5.1-codex-max": meta("responses", false, 1.25, 10),
  "gpt-5.1-codex-mini": meta("responses", false, 0.25, 2),
  "gpt-5": meta("responses", false, 1.07, 8.5),
  "gpt-5-codex": meta("responses", false, 1.07, 8.5),
  "gpt-5-nano": meta("responses", false, 0.05, 0.4),
  "grok-4.7": meta("responses", false, 2, 6),
  "grok-4.6": meta("responses", false, 2, 6),
  "grok-4.5": meta("responses", false, 2, 6),
  "grok-build-0.1": meta("responses", false, 1, 2),
  "muse-spark-1.3": meta("responses", false, 1.25, 4.25),
  "muse-spark-1.2": meta("responses", false, 1.25, 4.25),
  "muse-spark-1.3-contributor-free": meta("responses", true, 0, 0),

  // Messages API
  "claude-fable-5.1": meta("messages", false, 10, 50),
  "claude-fable-5": meta("messages", false, 10, 50),
  "claude-opus-5": meta("messages", false, 5, 25),
  "claude-opus-4.8": meta("messages", false, 5, 25),
  "claude-opus-4.7": meta("messages", false, 5, 25),
  "claude-opus-4.6": meta("messages", false, 5, 25),
  "claude-opus-4.5": meta("messages", false, 5, 25),
  "claude-sonnet-5": meta("messages", false, 2, 10),
  "claude-sonnet-4.6": meta("messages", false, 3, 15),
  "claude-sonnet-4.5": meta("messages", false, 3, 15),
  "claude-haiku-4.5": meta("messages", false, 1, 5),

  // Google-style endpoint (native Gemini request shape)
  "gemini-3.8-flash": meta("google", false, 1.5, 7.5),
  "gemini-3.7-flash": meta("google", false, 1.5, 7.5),
  "gemini-3.6-flash": meta("google", false, 1.5, 7.5),
  "gemini-3.5-flash": meta("google", false, 1.5, 9),
  "gemini-3.5-flash-lite": meta("google", false, 0.3, 2.5),
  "gemini-3.1-pro": meta("google", false, 2, 12),
  "gemini-3-flash": meta("google", false, 0.5, 3),

  // Messages API (Qwen)
  "qwen3.8-flash": meta("messages", false, 0.15, 0.47),
  "qwen3.7-max": meta("messages", false, 2.5, 7.5),
  "qwen3.7-plus": meta("messages", false, 0.4, 1.6),
  "qwen3.6-plus": meta("messages", false, 0.5, 3),
  "qwen3.5-plus": meta("messages", false, 0.2, 1.2),

  // Chat Completions API
  "deepseek-v4.1-flash": meta("chat_completions", false, 0.3, 1.2),
  "deepseek-v4-pro": meta("chat_completions", false, 1.74, 3.48),
  "deepseek-v4-flash": meta("chat_completions", false, 0.14, 0.28),
  "deepseek-v4-flash-vision-exp": meta("chat_completions", false, 0.14, 0.28),
  "minimax-m3": meta("chat_completions", false, 0.3, 1.2),
  "minimax-m2.7": meta("chat_completions", false, 0.3, 1.2),
  "minimax-m2.5": meta("chat_completions", false, 0.3, 1.2),
  "glm-5.3-flash": meta("chat_completions", false, 0.15, 0.5),
  "glm-5.3": meta("chat_completions", false, 1.4, 4.4),
  "glm-5.2": meta("chat_completions", false, 1.4, 4.4),
  "glm-5.1": meta("chat_completions", false, 1.4, 4.4),
  "glm-5": meta("chat_completions", false, 1, 3.2),
  "kimi-k2.5": meta("chat_completions", false, 0.6, 3),
  "kimi-k2.6": meta("chat_completions", false, 0.95, 4),
  "kimi-k2.7-code": meta("chat_completions", false, 0.95, 4),
  "kimi-k3": meta("chat_completions", false, 3, 15),
  "big-pickle": meta("chat_completions", true, 0, 0, { supportsText: true }),
  "mimo-v2.6-flash-free": meta("chat_completions", true, 0, 0),
  "mimo-v2.5-free": meta("chat_completions", true, 0, 0),
  "ling-3.0-flash-fin-free": meta("chat_completions", true, 0, 0),
  "nemotron-3-ultra-free": meta("chat_completions", true, 0, 0),
  "nemotron-3.5-lightning-free": meta("chat_completions", true, 0, 0),

  // SystemOne API (structured decisions, not text generation)
  "jev-1.13": systemoneMeta(false),
  "jev-1.13-free": systemoneMeta(true),
};

export function getZenModelMeta(modelId: string): ZenModelMeta | undefined {
  return ZEN_MODELS[modelId];
}

export function getZenModelProtocol(modelId: string): ZenEndpointProtocol {
  return ZEN_MODELS[modelId]?.endpointProtocol ?? "unknown";
}

export function isZenModelFree(modelId: string): boolean {
  return ZEN_MODELS[modelId]?.free ?? false;
}

export function listKnownZenModels(): Array<{ id: string } & ZenModelMeta> {
  return Object.entries(ZEN_MODELS).map(([id, m]) => ({ id, ...m }));
}

/**
 * Protocols whose request shape cannot be faithfully represented by the
 * generic Test Model UI (free-text prompt + max tokens):
 * - systemone: needs a typed `questions` object, not a prompt.
 * - google: native Gemini request shape is not implemented by the adapter.
 */
export const GENERIC_TEST_UNSUPPORTED_PROTOCOLS: readonly ZenEndpointProtocol[] = ["systemone", "google"];
