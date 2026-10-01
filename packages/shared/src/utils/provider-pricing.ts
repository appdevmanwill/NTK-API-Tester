import type { PricingClassification } from '../types/model';
import type { PricingUnit } from '../types/provider';

export interface ProviderPricingSource {
  unit: PricingUnit;
  currency?: string;
}

export const OPENROUTER_PRICING_SOURCE: ProviderPricingSource = { unit: 'per_token', currency: 'USD' };
export const OPENAI_PRICING_SOURCE: ProviderPricingSource = { unit: 'unknown' };
export const GROQ_PRICING_SOURCE: ProviderPricingSource = { unit: 'per_token', currency: 'USD' };
export const ANTHROPIC_PRICING_SOURCE: ProviderPricingSource = { unit: 'per_million_tokens', currency: 'USD' };

export interface ProviderPricingConfig {
  source: ProviderPricingSource;
  modelOverrides?: Record<string, { inputPerMillion: number; outputPerMillion: number }>;
}

export const PROVIDER_PRICING_CONFIGS: Record<string, ProviderPricingConfig> = {
  openrouter: { source: OPENROUTER_PRICING_SOURCE },
  groq: { source: GROQ_PRICING_SOURCE },
  anthropic: { source: ANTHROPIC_PRICING_SOURCE },
};

export function getProviderPricingConfig(providerId: string): ProviderPricingConfig | undefined {
  return PROVIDER_PRICING_CONFIGS[providerId];
}

export function classifyPricing(model: {
  pricing?: { input?: any; output?: any; prompt?: any; completion?: any } | null;
  id?: string;
}): PricingClassification {
  const inputPrice = model.pricing?.input ?? model.pricing?.prompt ?? null;
  const outputPrice = model.pricing?.output ?? model.pricing?.completion ?? null;

  if (inputPrice !== null || outputPrice !== null) {
    const input = typeof inputPrice === "string" ? parseFloat(inputPrice) : inputPrice;
    const output = typeof outputPrice === "string" ? parseFloat(outputPrice) : outputPrice;

    if (input === 0 && output === 0) return "free";
    if ((input !== null && input > 0) || (output !== null && output > 0)) return "paid";
    return "unknown";
  }

  const id = (model.id || "").toLowerCase();
  if (id.includes(":free") || id.endsWith("-free")) return "free";

  return "unknown";
}

export function normalizePricing(
  model: {
    pricing?: { input?: any; output?: any; prompt?: any; completion?: any } | null;
  },
  source?: ProviderPricingSource
): { inputPerMillion: number | null; outputPerMillion: number | null } {
  const rawInput = model.pricing?.input ?? model.pricing?.prompt ?? null;
  const rawOutput = model.pricing?.output ?? model.pricing?.completion ?? null;

  const input = rawInput !== null ? (typeof rawInput === "string" ? parseFloat(rawInput) : rawInput) : null;
  const output = rawOutput !== null ? (typeof rawOutput === "string" ? parseFloat(rawOutput) : rawOutput) : null;

  const unit = source?.unit ?? 'unknown';

  let inputPerMillion: number | null = null;
  let outputPerMillion: number | null = null;

  if (input !== null && isFinite(input)) {
    switch (unit) {
      case 'per_token':
        inputPerMillion = input * 1_000_000;
        break;
      case 'per_million_tokens':
        inputPerMillion = input;
        break;
      case 'per_request':
        inputPerMillion = null;
        break;
      default:
        inputPerMillion = null;
    }
  }
  if (output !== null && isFinite(output)) {
    switch (unit) {
      case 'per_token':
        outputPerMillion = output * 1_000_000;
        break;
      case 'per_million_tokens':
        outputPerMillion = output;
        break;
      case 'per_request':
        outputPerMillion = null;
        break;
      default:
        outputPerMillion = null;
    }
  }

  return { inputPerMillion, outputPerMillion };
}

export function calculateCost(
  inputPricePerMillion: number | null,
  outputPricePerMillion: number | null,
  inputTokens: number | null,
  outputTokens: number | null
): number | null {
  if (inputPricePerMillion === null && outputPricePerMillion === null) return null;
  const inputCost = inputPricePerMillion !== null && inputTokens !== null
    ? (inputPricePerMillion * inputTokens) / 1_000_000
    : 0;
  const outputCost = outputPricePerMillion !== null && outputTokens !== null
    ? (outputPricePerMillion * outputTokens) / 1_000_000
    : 0;
  return inputCost + outputCost;
}

export function errorToStatus(code: string): import('../types/status').ApiKeyStatus {
  switch (code) {
    case 'auth_failed': return 'auth_failed';
    case 'rate_limited': return 'rate_limited';
    case 'quota_exceeded': return 'quota_limited';
    case 'provider_down': return 'provider_down';
    case 'timeout': return 'unknown_error';
    default: return 'unknown_error';
  }
}