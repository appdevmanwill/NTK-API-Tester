/**
 * OpenCode Zen hard-coded metadata tests, verified against the official
 * documentation at https://opencode.ai/docs/zen (verified 2026-09-22).
 */
import { describe, it, expect } from "vitest";
import {
  getZenModelMeta,
  getZenModelProtocol,
  isZenModelFree,
  listKnownZenModels,
  GENERIC_TEST_UNSUPPORTED_PROTOCOLS,
} from "../providers/zen-model-metadata.js";

describe("Zen verified metadata (opencode.ai/docs/zen)", () => {
  it("qwen3.8-flash is NOT free: Messages protocol, $0.15/$0.47 per 1M", () => {
    const meta = getZenModelMeta("qwen3.8-flash")!;
    expect(meta).toBeDefined();
    expect(meta.endpointProtocol).toBe("messages");
    expect(meta.free).toBe(false);
    expect(meta.pricingClassification).toBe("paid");
    expect(meta.inputPricePerMillionTokens).toBe(0.15);
    expect(meta.outputPricePerMillionTokens).toBe(0.47);
  });

  it("mimo-v2.6-flash-free exists: Chat Completions, free", () => {
    const meta = getZenModelMeta("mimo-v2.6-flash-free")!;
    expect(meta).toBeDefined();
    expect(meta.endpointProtocol).toBe("chat_completions");
    expect(meta.free).toBe(true);
    expect(meta.pricingClassification).toBe("free");
    expect(meta.inputPricePerMillionTokens).toBe(0);
    expect(meta.outputPricePerMillionTokens).toBe(0);
  });

  it.each([
    ["big-pickle"],
    ["mimo-v2.5-free"],
    ["ling-3.0-flash-fin-free"],
    ["nemotron-3-ultra-free"],
    ["nemotron-3.5-lightning-free"],
    ["muse-spark-1.3-contributor-free"],
    ["jev-1.13-free"],
  ])("documented free model %s is classified free", (modelId) => {
    const meta = getZenModelMeta(modelId)!;
    expect(meta).toBeDefined();
    expect(meta.free).toBe(true);
    expect(meta.pricingClassification).toBe("free");
  });

  it("jev-1.13 is a SystemOne model with paid input pricing", () => {
    const meta = getZenModelMeta("jev-1.13")!;
    expect(meta.endpointProtocol).toBe("systemone");
    expect(meta.free).toBe(false);
    expect(meta.inputPricePerMillionTokens).toBeCloseTo(0.042, 6);
    // Jev models are structured-decision models, not text generators.
    expect(meta.supportsText).toBe(false);
    expect(meta.supportsStructuredOutput).toBe(true);
  });

  it("Gemini models use the Google-style endpoint protocol (not Messages)", () => {
    for (const id of ["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.1-pro", "gemini-3-flash"]) {
      expect(getZenModelProtocol(id)).toBe("google");
    }
  });

  it("every verified record carries verification metadata", () => {
    for (const model of listKnownZenModels()) {
      expect(model.verifiedAt).toBeTruthy();
      expect(model.sourceUrl).toBe("https://opencode.ai/docs/zen");
    }
  });

  it("unknown models normalize to unknown protocol and are never guessed free", () => {
    expect(getZenModelProtocol("totally-unknown-model")).toBe("unknown");
    expect(getZenModelMeta("totally-unknown-model")).toBeUndefined();
    expect(isZenModelFree("totally-unknown-model")).toBe(false);
  });

  it("grok-4.7 is present with documented pricing", () => {
    const meta = getZenModelMeta("grok-4.7")!;
    expect(meta.endpointProtocol).toBe("responses");
    expect(meta.inputPricePerMillionTokens).toBe(2);
    expect(meta.outputPricePerMillionTokens).toBe(6);
  });

  it("generic Test Model cannot drive systemone or google protocols", () => {
    expect(GENERIC_TEST_UNSUPPORTED_PROTOCOLS).toContain("systemone");
    expect(GENERIC_TEST_UNSUPPORTED_PROTOCOLS).toContain("google");
  });
});

describe("Zen adapter generic Test Model guard", () => {
  it("systemone and google models explain that generic testing is unsupported", async () => {
    const { OpenCodeZenAdapter } = await import("../providers/opencode-zen-adapter.js");
    const adapter = new OpenCodeZenAdapter("zen-test-key");

    const jev = await adapter.testModel("jev-1.13-free", "hi", 10);
    expect(jev.ok).toBe(false);
    expect(jev.error).toContain("not currently supported");
    expect(jev.error).toContain("systemone");

    const gemini = await adapter.testModel("gemini-3.8-flash", "hi", 10);
    expect(gemini.ok).toBe(false);
    expect(gemini.error).toContain("not currently supported");
    expect(gemini.error).toContain("google");
  });

  it("models with unverified protocol are rejected rather than guessed", async () => {
    const { OpenCodeZenAdapter } = await import("../providers/opencode-zen-adapter.js");
    const adapter = new OpenCodeZenAdapter("zen-test-key");

    const result = await adapter.testModel("brand-new-unverified-model", "hi", 10);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Protocol not yet verified");
  });
});
