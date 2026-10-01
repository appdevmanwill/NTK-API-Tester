import type { ModelPreferenceStrategy, PricingClassification } from "@ntk/shared";

/**
 * Minimal view of a persisted provider_models row used for selection.
 * Kept structural (not tied to the Drizzle row type) so both the Compare
 * route and unit tests can feed it directly.
 */
export interface SelectableModel {
  modelId: string;
  modelName: string;
  pricingClassification: PricingClassification | string | null;
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
}

export interface SelectedModel {
  modelId: string;
  modelName: string;
  pricingClassification: PricingClassification;
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
}

/**
 * Production model-selection strategy for Compare. Given the models
 * discovered for a key, pick the target model for the comparison run.
 */
export function selectModelByStrategy(
  models: SelectableModel[],
  strategy: ModelPreferenceStrategy,
  explicitModelId?: string,
): SelectedModel | null {
  if (models.length === 0) return null;

  let chosen: SelectableModel | undefined;

  switch (strategy) {
    case "explicit": {
      if (!explicitModelId) return null;
      chosen = models.find((m) => m.modelId === explicitModelId);
      break;
    }
    case "free_only": {
      chosen = models.find((m) => m.pricingClassification === "free");
      break;
    }
    case "paid_only": {
      chosen = models.find((m) => m.pricingClassification === "paid");
      break;
    }
    case "provider_default":
    default: {
      chosen = models[0];
      break;
    }
  }

  if (!chosen) return null;

  return {
    modelId: chosen.modelId,
    modelName: chosen.modelName,
    pricingClassification: (chosen.pricingClassification ?? "unknown") as PricingClassification,
    inputPricePerMillionTokens: chosen.inputPricePerMillionTokens ?? null,
    outputPricePerMillionTokens: chosen.outputPricePerMillionTokens ?? null,
  };
}

/**
 * Endpoint protocols the generic Test Model path can actually execute with a
 * free-text prompt. Anything else (Zen SystemOne typed-question models,
 * Google-style endpoints, unknown protocols) must never be auto-picked for a
 * generic generation test.
 */
export const GENERATION_TESTABLE_PROTOCOLS: ReadonlySet<string> = new Set([
  "chat_completions",
  "responses",
  "messages",
  "generate_content",
]);

/**
 * Minimal view of a discovered model used when choosing the target for the
 * full key test's single generation probe.
 */
export interface GenerationTokenModelInput {
  modelId: string;
  modelName?: string | null;
  pricingClassification: PricingClassification | string | null;
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
  endpointProtocol: string | null;
}

export interface GenerationTokenModel {
  modelId: string;
  modelName: string;
  pricingClassification: PricingClassification;
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
}

export const NO_TESTABLE_MODEL_REASON = "SKIPPED — no generically testable model";

/**
 * Pick a safe model for the full key test's generation probe.
 *
 * Preference order:
 * 1. free + generically testable (first listed);
 * 2. paid + generically testable, lowest input price first (unknown prices last);
 * 3. none => null (the caller must SKIP generation, not fail the key).
 *
 * A model whose endpointProtocol is not in GENERATION_TESTABLE_PROTOCOLS is
 * never selected — e.g. OpenCode Zen systemone/google/unknown models, which
 * the generic prompt cannot drive.
 */
export function selectGenerationTokenModel(
  models: GenerationTokenModelInput[],
): GenerationTokenModel | null {
  const testable = models.filter(
    (m) => m.endpointProtocol !== null && GENERATION_TESTABLE_PROTOCOLS.has(m.endpointProtocol),
  );
  if (testable.length === 0) return null;

  const toResult = (m: GenerationTokenModelInput): GenerationTokenModel => ({
    modelId: m.modelId,
    modelName: m.modelName ?? m.modelId,
    pricingClassification: (m.pricingClassification ?? "unknown") as PricingClassification,
    inputPricePerMillionTokens: m.inputPricePerMillionTokens ?? null,
    outputPricePerMillionTokens: m.outputPricePerMillionTokens ?? null,
  });

  const free = testable.find((m) => m.pricingClassification === "free");
  if (free) return toResult(free);

  const paid = testable
    .filter((m) => m.pricingClassification === "paid")
    .sort((a, b) => {
      const pa = a.inputPricePerMillionTokens ?? Number.POSITIVE_INFINITY;
      const pb = b.inputPricePerMillionTokens ?? Number.POSITIVE_INFINITY;
      return pa - pb;
    })[0];
  if (paid) return toResult(paid);

  // Unknown pricing but still generically executable: usable, cheapest-known
  // ordering does not apply.
  return toResult(testable[0]);
}
