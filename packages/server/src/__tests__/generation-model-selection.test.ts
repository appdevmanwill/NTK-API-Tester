/**
 * Safe generation-target selection for the full key test.
 *
 * The V10 defect: "first free model otherwise first model" could pick an
 * OpenCode Zen systemone/google/unknown model the generic Test Model path
 * cannot execute. The helper must never return such a model, and must return
 * null (=> SKIP generation) when nothing testable exists.
 */
import { describe, it, expect } from "vitest";
import {
  selectGenerationTokenModel,
  NO_TESTABLE_MODEL_REASON,
  GENERATION_TESTABLE_PROTOCOLS,
} from "../services/model-selection.js";

function m(overrides: {
  modelId: string;
  protocol?: string | null;
  pricing?: "free" | "paid" | "unknown";
  input?: number | null;
}) {
  return {
    modelId: overrides.modelId,
    modelName: overrides.modelId,
    pricingClassification: overrides.pricing ?? "unknown",
    inputPricePerMillionTokens: overrides.input ?? null,
    outputPricePerMillionTokens: null,
    endpointProtocol: overrides.protocol ?? null,
  };
}

describe("selectGenerationTokenModel", () => {
  it("prefers a free + generically testable model", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "paid-chat", protocol: "chat_completions", pricing: "paid", input: 2 }),
      m({ modelId: "free-chat", protocol: "chat_completions", pricing: "free", input: 0 }),
    ]);
    expect(choice?.modelId).toBe("free-chat");
  });

  it("falls back to the cheapest paid testable model", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "expensive", protocol: "responses", pricing: "paid", input: 10 }),
      m({ modelId: "cheap", protocol: "chat_completions", pricing: "paid", input: 0.2 }),
      m({ modelId: "unknown-price", protocol: "messages", pricing: "unknown" }),
    ]);
    expect(choice?.modelId).toBe("cheap");
  });

  it("sorts unknown-priced paid models after priced ones", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "no-price", protocol: "chat_completions", pricing: "paid", input: null }),
      m({ modelId: "priced", protocol: "chat_completions", pricing: "paid", input: 5 }),
    ]);
    expect(choice?.modelId).toBe("priced");
  });

  it("never picks a Zen systemone model", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "jev-1.13-free", protocol: "systemone", pricing: "free" }),
      m({ modelId: "paid-chat", protocol: "chat_completions", pricing: "paid", input: 1 }),
    ]);
    expect(choice?.modelId).toBe("paid-chat");
  });

  it("never picks a Zen google-protocol model", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "gemini-3.8-flash", protocol: "google", pricing: "paid" }),
      m({ modelId: "glm-5.3", protocol: "chat_completions", pricing: "paid", input: 1.4 }),
    ]);
    expect(choice?.modelId).toBe("glm-5.3");
  });

  it("never picks an unknown-protocol model", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "mystery", protocol: "unknown", pricing: "free" }),
    ]);
    expect(choice).toBeNull();
  });

  it("returns null (SKIP) when ALL models use untestable protocols", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "jev-1.13-free", protocol: "systemone", pricing: "free" }),
      m({ modelId: "gemini-3.8-flash", protocol: "google", pricing: "paid" }),
      m({ modelId: "unlisted", protocol: "unknown", pricing: "free" }),
    ]);
    expect(choice).toBeNull();
    expect(NO_TESTABLE_MODEL_REASON).toMatch(/SKIPPED/);
  });

  it("returns null for an empty list", () => {
    expect(selectGenerationTokenModel([])).toBeNull();
  });

  it("null-protocol models are never selected", () => {
    const choice = selectGenerationTokenModel([m({ modelId: "bare", protocol: null, pricing: "free" })]);
    expect(choice).toBeNull();
  });

  it("keeps responses/messages/chat_completions testable", () => {
    expect(GENERATION_TESTABLE_PROTOCOLS.has("responses")).toBe(true);
    expect(GENERATION_TESTABLE_PROTOCOLS.has("messages")).toBe(true);
    expect(GENERATION_TESTABLE_PROTOCOLS.has("chat_completions")).toBe(true);
    expect(GENERATION_TESTABLE_PROTOCOLS.has("systemone")).toBe(false);
    expect(GENERATION_TESTABLE_PROTOCOLS.has("google")).toBe(false);
    expect(GENERATION_TESTABLE_PROTOCOLS.has("unknown")).toBe(false);
  });

  it("preserves pricing metadata for cost calculation", () => {
    const choice = selectGenerationTokenModel([
      m({ modelId: "priced", protocol: "chat_completions", pricing: "paid", input: 1.5 }),
    ]);
    expect(choice?.inputPricePerMillionTokens).toBe(1.5);
    expect(choice?.pricingClassification).toBe("paid");
  });
});
