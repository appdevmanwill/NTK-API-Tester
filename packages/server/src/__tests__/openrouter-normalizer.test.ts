import { describe, it, expect } from "vitest";
import { classifyPricing, normalizePricing, OPENROUTER_PRICING_SOURCE } from "@ntk/shared";

describe("OpenRouter pricing format", () => {
  describe("classifyPricing with prompt/completion strings", () => {
    it("classifies free models (prompt=0, completion=0)", () => {
      expect(classifyPricing({ pricing: { prompt: "0", completion: "0" } })).toBe("free");
    });

    it("classifies paid models with small prompt price", () => {
      expect(classifyPricing({ pricing: { prompt: "0.000001", completion: "0.000002" } })).toBe("paid");
    });

    it("classifies paid models with larger prompt price", () => {
      expect(classifyPricing({ pricing: { prompt: "0.002", completion: "0.006" } })).toBe("paid");
    });

    it("classifies models with only prompt as paid", () => {
      expect(classifyPricing({ pricing: { prompt: "0.001", completion: "0" } })).toBe("paid");
    });

    it("classifies models with only completion (non-zero) as paid", () => {
      // outputPrice = parseFloat("0.002") > 0, so it's paid even without prompt
      expect(classifyPricing({ pricing: { completion: "0.002" } })).toBe("paid");
    });

    it("returns unknown when prompt is missing and completion is 0", () => {
      // inputPrice = null, outputPrice = parseFloat("0") = 0
      // Neither input > 0 nor output > 0, and they're not both 0 (input is null)
      expect(classifyPricing({ pricing: { completion: "0" } })).toBe("unknown");
    });
  });

  describe("normalizePricing with prompt/completion strings", () => {
    it("converts per-token string prices to per-million", () => {
      const result = normalizePricing({ pricing: { prompt: "0.000001", completion: "0.000002" } }, OPENROUTER_PRICING_SOURCE);
      expect(result.inputPerMillion).toBeCloseTo(1.0);
      expect(result.outputPerMillion).toBeCloseTo(2.0);
    });

    it("converts per-token string prices to per-million (larger values)", () => {
      const result = normalizePricing({ pricing: { prompt: "1.5", completion: "3.0" } }, OPENROUTER_PRICING_SOURCE);
      expect(result.inputPerMillion).toBe(1_500_000);
      expect(result.outputPerMillion).toBe(3_000_000);
    });

    it("handles typical OpenRouter free-tier pricing", () => {
      const result = normalizePricing({ pricing: { prompt: "0", completion: "0" } }, OPENROUTER_PRICING_SOURCE);
      expect(result.inputPerMillion).toBe(0);
      expect(result.outputPerMillion).toBe(0);
    });

    it("handles mixed: prompt present, completion missing", () => {
      const result = normalizePricing({ pricing: { prompt: "0.001" } }, OPENROUTER_PRICING_SOURCE);
      expect(result.inputPerMillion).toBeCloseTo(1000);
      expect(result.outputPerMillion).toBeNull();
    });
  });

  describe("OpenRouter free-tier model ID detection", () => {
    it("detects :free in OpenRouter model IDs", () => {
      expect(classifyPricing({ id: "meta-llama/llama-3.1-8b-instruct:free" })).toBe("free");
    });

    it("detects -free suffix in model IDs", () => {
      expect(classifyPricing({ id: "gpt-4o-free" })).toBe("free");
    });

    it("does not classify 'free' in middle of ID as free without suffix", () => {
      expect(classifyPricing({ id: "freedom-model-1" })).toBe("unknown");
    });
  });

  describe("OpenRouter edge cases", () => {
    it("handles empty string pricing values", () => {
      // parseFloat("") returns NaN
      const result = normalizePricing({ pricing: { prompt: "", completion: "" } }, OPENROUTER_PRICING_SOURCE);
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });

    it("classifies negative pricing as unknown (not > 0)", () => {
      // Negative pricing: parseFloat("-0.001") < 0, not > 0
      // Since both are < 0 (not 0), and neither > 0, returns unknown
      expect(classifyPricing({ pricing: { prompt: "-0.001", completion: "-0.002" } })).toBe("unknown");
    });

    it("handles very small per-token prices (< 0.1 threshold)", () => {
      const result = normalizePricing({ pricing: { prompt: "0.0000003", completion: "0.000001" } }, OPENROUTER_PRICING_SOURCE);
      expect(result.inputPerMillion).toBeCloseTo(0.3);
      expect(result.outputPerMillion).toBeCloseTo(1.0);
    });
  });
});
