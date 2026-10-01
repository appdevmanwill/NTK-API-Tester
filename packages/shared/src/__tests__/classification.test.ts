/**
 * Shared package tests — these import the REAL production exports from the
 * package root (no copied logic).
 */
import { describe, it, expect } from "vitest";
import {
  classifyPricing,
  normalizePricing,
  calculateCost,
  errorToStatus,
  sanitizeProviderErrorDetail,
  OPENROUTER_PRICING_SOURCE,
  GROQ_PRICING_SOURCE,
} from "../index.js";

describe("classifyPricing (production import)", () => {
  it("classifies zero numeric pricing as free", () => {
    expect(classifyPricing({ pricing: { input: 0, output: 0 } })).toBe("free");
  });

  it("classifies zero string pricing as free (OpenRouter format)", () => {
    expect(classifyPricing({ pricing: { prompt: "0", completion: "0" } })).toBe("free");
  });

  it("classifies positive numeric pricing as paid", () => {
    expect(classifyPricing({ pricing: { input: 0.03, output: 0.06 } })).toBe("paid");
  });

  it("classifies string per-token pricing as paid", () => {
    expect(classifyPricing({ pricing: { prompt: "0.000001", completion: "0.000002" } })).toBe("paid");
  });

  it("classifies one-sided pricing as paid", () => {
    expect(classifyPricing({ pricing: { input: 0.001, output: 0 } })).toBe("paid");
  });

  it("returns unknown when pricing is absent", () => {
    expect(classifyPricing({ id: "some-model" })).toBe("unknown");
  });

  it("returns unknown for null/undefined pricing objects", () => {
    expect(classifyPricing({ pricing: null })).toBe("unknown");
    expect(classifyPricing({ pricing: undefined })).toBe("unknown");
  });

  it("detects :free and -free model ID suffixes", () => {
    expect(classifyPricing({ id: "meta-llama/llama-3.1-8b-instruct:free" })).toBe("free");
    expect(classifyPricing({ id: "gpt-4o-free" })).toBe("free");
    expect(classifyPricing({ id: "MODEL-FREE" })).toBe("free"); // case-insensitive
  });

  it("does not treat 'free' mid-ID as free", () => {
    expect(classifyPricing({ id: "freedom-model-1" })).toBe("unknown");
  });

  it("treats zero output with missing input as unknown", () => {
    expect(classifyPricing({ pricing: { completion: "0" } })).toBe("unknown");
  });
});

describe("normalizePricing (production import)", () => {
  it("converts per-token string prices to per-million", () => {
    const result = normalizePricing({ pricing: { prompt: "0.000001", completion: "0.000002" } }, OPENROUTER_PRICING_SOURCE);
    expect(result.inputPerMillion).toBeCloseTo(1.0);
    expect(result.outputPerMillion).toBeCloseTo(2.0);
  });

  it("converts per-token numeric prices to per-million", () => {
    const result = normalizePricing({ pricing: { input: 0.0000015, output: 0.000003 } }, GROQ_PRICING_SOURCE);
    expect(result.inputPerMillion).toBeCloseTo(1.5);
    expect(result.outputPerMillion).toBeCloseTo(3.0);
  });

  it("returns null for unknown pricing units (never infers unit from magnitude)", () => {
    const result = normalizePricing({ pricing: { input: 2.5, output: 10 } });
    expect(result.inputPerMillion).toBeNull();
    expect(result.outputPerMillion).toBeNull();
  });

  it("handles missing and partial pricing", () => {
    expect(normalizePricing({ pricing: {} }, OPENROUTER_PRICING_SOURCE)).toEqual({ inputPerMillion: null, outputPerMillion: null });
    const partial = normalizePricing({ pricing: { prompt: "0.001" } }, OPENROUTER_PRICING_SOURCE);
    expect(partial.inputPerMillion).toBeCloseTo(1000);
    expect(partial.outputPerMillion).toBeNull();
  });

  it("handles NaN/empty-string values as null", () => {
    const result = normalizePricing({ pricing: { prompt: "", completion: "abc" } }, OPENROUTER_PRICING_SOURCE);
    expect(result.inputPerMillion).toBeNull();
    expect(result.outputPerMillion).toBeNull();
  });
});

describe("calculateCost (shared deterministic cost function)", () => {
  it("computes (inputPrice * inputTokens + outputPrice * outputTokens) / 1e6", () => {
    expect(calculateCost(2.5, 10, 10, 5)).toBeCloseTo((2.5 * 10 + 10 * 5) / 1_000_000, 12);
    expect(calculateCost(3, 15, 100, 50)).toBeCloseTo((3 * 100 + 15 * 50) / 1_000_000, 12);
  });

  it("returns null when pricing is unknown", () => {
    expect(calculateCost(null, null, 10, 5)).toBeNull();
  });

  it("treats null token counts as zero contribution", () => {
    expect(calculateCost(2.5, null, null, 5)).toBeCloseTo(0, 12);
    expect(calculateCost(null, 10, 10, null)).toBeCloseTo(0, 12);
  });

  it("free models cost exactly 0", () => {
    expect(calculateCost(0, 0, 1000, 1000)).toBe(0);
  });
});

describe("errorToStatus (production import)", () => {
  it("maps provider error codes to API key statuses", () => {
    expect(errorToStatus("auth_failed")).toBe("auth_failed");
    expect(errorToStatus("rate_limited")).toBe("rate_limited");
    expect(errorToStatus("quota_exceeded")).toBe("quota_limited");
    expect(errorToStatus("provider_down")).toBe("provider_down");
    expect(errorToStatus("timeout")).toBe("unknown_error");
    expect(errorToStatus("anything-else")).toBe("unknown_error");
  });
});

describe("sanitizeProviderErrorDetail (production import)", () => {
  it("redacts secret-looking values", () => {
    const detail = sanitizeProviderErrorDetail(`invalid key sk-abcdefghijklmnop12345 rejected`);
    expect(detail).not.toContain("sk-abcdefghijklmnop12345");
  });
});
