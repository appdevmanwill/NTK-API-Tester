import { describe, it, expect } from "vitest";
import { classifyPricing, normalizePricing } from "@ntk/shared";
import { OPENROUTER_PRICING_SOURCE, GROQ_PRICING_SOURCE, OPENAI_PRICING_SOURCE } from "@ntk/shared";

describe("classifyPricing()", () => {
  describe("free models", () => {
    it("classifies numeric zero pricing as free", () => {
      expect(classifyPricing({ pricing: { input: 0, output: 0 } })).toBe("free");
    });

    it("classifies string zero pricing as free", () => {
      expect(classifyPricing({ pricing: { input: "0", output: "0" } })).toBe("free");
    });

    it("classifies OpenRouter prompt/completion string zeros as free", () => {
      expect(classifyPricing({ pricing: { prompt: "0", completion: "0" } })).toBe("free");
    });

    it("classifies model ID ending with -free as free", () => {
      expect(classifyPricing({ id: "some-model-free" })).toBe("free");
    });

    it('classifies model ID containing ":free" as free', () => {
      expect(classifyPricing({ id: "meta-llama/llama-3-8b:free" })).toBe("free");
    });

    it("classifies model ID with :free suffix case-insensitively", () => {
      expect(classifyPricing({ id: "Model:Free" })).toBe("free");
    });
  });

  describe("paid models", () => {
    it("classifies positive numeric pricing as paid", () => {
      expect(classifyPricing({ pricing: { input: 0.01, output: 0.03 } })).toBe("paid");
    });

    it("classifies string pricing > 0 as paid", () => {
      expect(classifyPricing({ pricing: { input: "0.002", output: "0.006" } })).toBe("paid");
    });

    it("classifies OpenRouter prompt/completion strings as paid", () => {
      expect(classifyPricing({ pricing: { prompt: "0.002", completion: "0.006" } })).toBe("paid");
    });

    it("classifies models with only input price > 0 as paid", () => {
      expect(classifyPricing({ pricing: { input: 2.5, output: null } })).toBe("paid");
    });

    it("classifies models with only output price > 0 as paid", () => {
      expect(classifyPricing({ pricing: { input: null, output: 0.01 } })).toBe("paid");
    });

    it("classifies large inputPrice as paid", () => {
      expect(classifyPricing({ pricing: { input: 2.5, output: 10 } })).toBe("paid");
    });
  });

  describe("unknown models", () => {
    it("returns unknown when no pricing info", () => {
      expect(classifyPricing({})).toBe("unknown");
    });

    it("returns unknown when pricing is null", () => {
      expect(classifyPricing({ pricing: null })).toBe("unknown");
    });

    it("returns unknown when pricing is undefined", () => {
      expect(classifyPricing({ pricing: undefined })).toBe("unknown");
    });

    it("returns unknown when one price is zero and other is null", () => {
      expect(classifyPricing({ pricing: { input: 0, output: null } })).toBe("unknown");
    });

    it("returns unknown when model has id but no pricing", () => {
      expect(classifyPricing({ id: "gpt-4" })).toBe("unknown");
    });

    it("returns unknown for id with no free suffix and no pricing", () => {
      expect(classifyPricing({ id: "claude-3-opus" })).toBe("unknown");
    });
  });
});

describe("normalizePricing()", () => {
  describe("OpenRouter source (per-token strings)", () => {
    it("converts per-token string pricing to per-million", () => {
      const result = normalizePricing(
        { pricing: { prompt: "0.000002", completion: "0.000006" } },
        OPENROUTER_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBe(2);
      expect(result.outputPerMillion).toBe(6);
    });

    it("converts small per-token string pricing to per-million", () => {
      const result = normalizePricing(
        { pricing: { prompt: "0.0000001", completion: "0.0000003" } },
        OPENROUTER_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBeCloseTo(0.1);
      expect(result.outputPerMillion).toBeCloseTo(0.3);
    });

    it("handles partial pricing (only prompt)", () => {
      const result = normalizePricing(
        { pricing: { prompt: "0.000002" } },
        OPENROUTER_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBe(2);
      expect(result.outputPerMillion).toBeNull();
    });
  });

  describe("Groq source (per-token numbers)", () => {
    it("converts per-token number pricing to per-million", () => {
      const result = normalizePricing(
        { pricing: { input: 0.000002, output: 0.000006 } },
        GROQ_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBe(2);
      expect(result.outputPerMillion).toBe(6);
    });

    it("converts small per-token number pricing to per-million", () => {
      const result = normalizePricing(
        { pricing: { input: 0.0000001, output: 0.0000003 } },
        GROQ_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBeCloseTo(0.1);
      expect(result.outputPerMillion).toBeCloseTo(0.3);
    });

    it("handles partial pricing (only input)", () => {
      const result = normalizePricing(
        { pricing: { input: 0.000002 } },
        GROQ_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBe(2);
      expect(result.outputPerMillion).toBeNull();
    });
  });

  describe("OpenAI source (unknown unit)", () => {
    it("returns null for unknown unit", () => {
      const result = normalizePricing(
        { pricing: { input: 0.002, output: 0.006 } },
        OPENAI_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });
  });

  describe("no source provided (unknown unit)", () => {
    it("returns null when no source is provided", () => {
      const result = normalizePricing({ pricing: { input: 0.002, output: 0.006 } });
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });
  });

  describe("null/missing pricing", () => {
    it("returns null for missing pricing", () => {
      const result = normalizePricing({});
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });

    it("returns null for null pricing", () => {
      const result = normalizePricing({ pricing: null });
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });

    it("returns null for partial pricing (only input)", () => {
      const result = normalizePricing({ pricing: { input: 0.01 } });
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });

    it("handles input/prompt alias", () => {
      const r1 = normalizePricing({ pricing: { input: 0.01 } });
      const r2 = normalizePricing({ pricing: { prompt: 0.01 } });
      expect(r1.inputPerMillion).toBe(r2.inputPerMillion);
    });

    it("handles output/completion alias", () => {
      const r1 = normalizePricing({ pricing: { output: 0.03 } });
      const r2 = normalizePricing({ pricing: { completion: 0.03 } });
      expect(r1.outputPerMillion).toBe(r2.outputPerMillion);
    });
  });

  describe("edge cases", () => {
    it("handles Infinity gracefully", () => {
      const result = normalizePricing(
        { pricing: { input: Infinity, output: 0 } },
        GROQ_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBe(0);
    });

    it("handles NaN gracefully", () => {
      const result = normalizePricing(
        { pricing: { input: NaN, output: NaN } },
        GROQ_PRICING_SOURCE
      );
      expect(result.inputPerMillion).toBeNull();
      expect(result.outputPerMillion).toBeNull();
    });
  });
});
