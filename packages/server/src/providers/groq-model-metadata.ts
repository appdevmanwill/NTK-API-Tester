/**
 * Published pricing/protocol snapshot, verified 2026-09-30 against
 * https://console.groq.com/docs/models and /docs/model/openai/gpt-oss-20b.
 * This is metadata only: it never adds a model to a credential's live listing
 * or proves access/billing. Non-token billing stays null in token cost fields.
 * Unknown IDs stay unknown and are not assumed safe for a generic chat probe.
 */
export interface GroqModelMetadata {
  input: number | null;
  output: number | null;
  protocol: "chat_completions" | "unknown";
  text: boolean;
  audioInput?: boolean;
  audioOutput?: boolean;
}

export const GROQ_MODEL_METADATA: Readonly<Record<string, GroqModelMetadata>> = {
  "openai/gpt-oss-20b": { input: 0.075, output: 0.30, protocol: "chat_completions", text: true },
  "openai/gpt-oss-120b": { input: 0.15, output: 0.60, protocol: "chat_completions", text: true },
  "qwen/qwen3.8-27b": { input: 0.80, output: 4.00, protocol: "chat_completions", text: true },
  // Moderation models are deliberately excluded from the generic text probe.
  "openai/gpt-oss-safeguard-20b": { input: 0.075, output: 0.30, protocol: "unknown", text: true },
  "meta-llama/llama-prompt-guard-2-22m": { input: 0.03, output: 0.03, protocol: "unknown", text: true },
  "meta-llama/llama-prompt-guard-2-86m": { input: 0.04, output: 0.04, protocol: "unknown", text: true },
  "canopylabs/orpheus-arabic-saudi": { input: null, output: null, protocol: "unknown", text: false, audioOutput: true },
  "canopylabs/orpheus-v1-english": { input: null, output: null, protocol: "unknown", text: false, audioOutput: true },
  "whisper-large-v3": { input: null, output: null, protocol: "unknown", text: false, audioInput: true },
  "whisper-large-v3-turbo": { input: null, output: null, protocol: "unknown", text: false, audioInput: true },
};
