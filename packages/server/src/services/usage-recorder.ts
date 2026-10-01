import { v4 as uuidv4 } from "uuid";
import { db, usageRecords } from "@ntk/db";
import { calculateCost } from "@ntk/shared";
import type { NormalizedModel } from "@ntk/shared";

export interface UsageRecordInput {
  actualModelId?: string | null;
  providerReportedCost?: number | null;
  apiKeyId: string;
  projectId: string | null;
  providerId: string;
  modelId: string;
  pricingClassification: "free" | "paid" | "unknown";
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  responseTimeMs: number;
  status: "success" | "error";
  errorMessage: string | null;
  source?: "ntk_tester_observed" | "provider_reported";
  model?: NormalizedModel;
}

export function recordUsage(input: UsageRecordInput): string {
  const now = new Date().toISOString();
  const id = uuidv4();

  let estimatedCost: number | null = null;
  if (input.model && !(input.providerId === 'openrouter' && input.pricingClassification === 'unknown')) {
    estimatedCost = calculateCost(
      input.model.inputPricePerMillionTokens,
      input.model.outputPricePerMillionTokens,
      input.inputTokens ?? null,
      input.outputTokens ?? null
    );
  }

  db.insert(usageRecords)
    .values({
      id,
      apiKeyId: input.apiKeyId,
      projectId: input.projectId,
      providerId: input.providerId,
      modelId: input.modelId,
      pricingClassification: input.pricingClassification,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      totalTokens: input.totalTokens,
      estimatedCost,
      actualModelId: input.actualModelId ?? null,
      providerReportedCost: input.providerReportedCost ?? null,
      responseTimeMs: input.responseTimeMs,
      status: input.status,
      errorMessage: input.errorMessage,
      source: input.source ?? "ntk_tester_observed",
      timestamp: now,
    })
    .run();

  return id;
}

export function recordUsageBatch(inputs: UsageRecordInput[]): string[] {
  const now = new Date().toISOString();
  const ids = inputs.map(() => uuidv4());

  const values = inputs.map((input, i) => {
    let estimatedCost: number | null = null;
    if (input.model && !(input.providerId === 'openrouter' && input.pricingClassification === 'unknown')) {
      estimatedCost = calculateCost(
        input.model.inputPricePerMillionTokens,
        input.model.outputPricePerMillionTokens,
        input.inputTokens ?? null,
        input.outputTokens ?? null
      );
    }
    return {
      id: ids[i],
      apiKeyId: input.apiKeyId,
      projectId: input.projectId,
      providerId: input.providerId,
      modelId: input.modelId,
      pricingClassification: input.pricingClassification,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      totalTokens: input.totalTokens,
      estimatedCost,
      actualModelId: input.actualModelId ?? null,
      providerReportedCost: input.providerReportedCost ?? null,
      responseTimeMs: input.responseTimeMs,
      status: input.status,
      errorMessage: input.errorMessage,
      source: input.source ?? "ntk_tester_observed",
      timestamp: now,
    };
  });

  db.insert(usageRecords).values(values).run();
  return ids;
}