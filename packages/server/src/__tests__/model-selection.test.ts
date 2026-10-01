import { describe, it, expect } from "vitest";
import { selectModelByStrategy, type SelectableModel } from "../services/model-selection.js";

/**
 * These tests exercise the REAL production selection function used by the
 * Compare route (services/model-selection.ts) — not a copy of its logic.
 */

const freeModel: SelectableModel = {
  modelId: "llama-3-8b:free",
  modelName: "Llama 3 8B Free",
  pricingClassification: "free",
  inputPricePerMillionTokens: 0,
  outputPricePerMillionTokens: 0,
};

const paidModel: SelectableModel = {
  modelId: "gpt-4o",
  modelName: "GPT-4o",
  pricingClassification: "paid",
  inputPricePerMillionTokens: 2.5,
  outputPricePerMillionTokens: 10,
};

const unknownModel: SelectableModel = {
  modelId: "mystery-model",
  modelName: "Mystery Model",
  pricingClassification: "unknown",
  inputPricePerMillionTokens: null,
  outputPricePerMillionTokens: null,
};

describe("selectModelByStrategy (production Compare selection logic)", () => {
  describe("free_only", () => {
    it("returns the first free model when available", () => {
      const result = selectModelByStrategy([paidModel, freeModel], "free_only");
      expect(result).not.toBeNull();
      expect(result!.modelId).toBe("llama-3-8b:free");
      expect(result!.pricingClassification).toBe("free");
    });

    it("returns null when no free models exist", () => {
      expect(selectModelByStrategy([paidModel], "free_only")).toBeNull();
    });

    it("returns null for an empty list", () => {
      expect(selectModelByStrategy([], "free_only")).toBeNull();
    });

    it("returns the first free model when several exist", () => {
      const second: SelectableModel = { ...freeModel, modelId: "llama-3-70b:free", modelName: "Llama 3 70B Free" };
      expect(selectModelByStrategy([freeModel, second], "free_only")!.modelId).toBe("llama-3-8b:free");
    });
  });

  describe("paid_only", () => {
    it("returns the first paid model when available", () => {
      expect(selectModelByStrategy([freeModel, paidModel], "paid_only")!.modelId).toBe("gpt-4o");
    });

    it("returns null when no paid models exist", () => {
      expect(selectModelByStrategy([freeModel], "paid_only")).toBeNull();
    });

    it("ignores unknown-pricing models", () => {
      expect(selectModelByStrategy([unknownModel, paidModel], "paid_only")!.modelId).toBe("gpt-4o");
    });
  });

  describe("explicit", () => {
    it("returns the specified model", () => {
      const result = selectModelByStrategy([freeModel, paidModel], "explicit", "gpt-4o");
      expect(result!.modelId).toBe("gpt-4o");
    });

    it("returns null when the model is not in the list", () => {
      expect(selectModelByStrategy([freeModel, paidModel], "explicit", "nonexistent")).toBeNull();
    });

    it("returns null when no explicit id is provided", () => {
      expect(selectModelByStrategy([freeModel, paidModel], "explicit")).toBeNull();
    });
  });

  describe("provider_default", () => {
    it("returns the first model regardless of pricing", () => {
      expect(selectModelByStrategy([paidModel, freeModel], "provider_default")!.modelId).toBe("gpt-4o");
    });

    it("returns the first model for an unrecognized strategy value", () => {
      expect(selectModelByStrategy([freeModel, paidModel], "unknown-strategy" as any)!.modelId).toBe("llama-3-8b:free");
    });

    it("returns null for an empty list", () => {
      expect(selectModelByStrategy([], "provider_default")).toBeNull();
    });
  });

  describe("output shape", () => {
    it("normalizes null classification to unknown and preserves pricing", () => {
      const row: SelectableModel = {
        modelId: "row-model",
        modelName: "Row Model",
        pricingClassification: null,
        inputPricePerMillionTokens: null,
        outputPricePerMillionTokens: null,
      };
      const result = selectModelByStrategy([row], "provider_default")!;
      expect(result.pricingClassification).toBe("unknown");
      expect(result.inputPricePerMillionTokens).toBeNull();
      expect(result.outputPricePerMillionTokens).toBeNull();
    });

    it("carries per-million pricing through for cost calculation", () => {
      const result = selectModelByStrategy([paidModel], "paid_only")!;
      expect(result.inputPricePerMillionTokens).toBe(2.5);
      expect(result.outputPricePerMillionTokens).toBe(10);
    });
  });
});
