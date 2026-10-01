import { v4 as uuidv4 } from "uuid";
import { db, apiKeys, providerModels, usageRecords, apiTests, quotaSnapshots, eq, and } from "@ntk/db";
import { createAdapter } from "../providers/adapter-factory.js";
import { calculateCost } from "@ntk/shared";
import { persistProviderKeyData } from "../services/provider-key-data.js";
import { recordUsage } from "../services/usage-recorder.js";
import type { ModelTestResult, PricingClassification } from "@ntk/shared";
import type { NormalizedQuotaInfo, NormalizedProviderError } from "@ntk/shared";

function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const status = raw.match(/HTTP\s+(\d{3})/i)?.[1];
  const lower = raw.toLowerCase();
  if (status) return `Provider request failed with HTTP ${status}`;
  if (lower.includes("timeout")) return "Provider request timed out";
  if (lower.includes("401") || lower.includes("403") || lower.includes("unauthorized")) return "Authentication failed";
  if (lower.includes("429") || lower.includes("rate limit")) return "Rate limit exceeded";
  if (lower.includes("quota") || lower.includes("limit exceeded")) return "Provider quota exceeded";
  return "Provider request failed";
}

function safeNormalizedError(error: unknown, adapter: { normalizeError(error: unknown): NormalizedProviderError }): NormalizedProviderError | null {
  if (!error) return null;
  const normalized = adapter.normalizeError(error);
  return { ...normalized, message: safeErrorMessage(error) };
}

export class ModelValidationError extends Error { constructor(public httpStatus: number, message: string) { super(message); } }

/** Single-model production path shared by the UI and bounded provider validator. */
export async function testStoredModel(keyId: string, modelId: string, options?: {prompt?: string; maxTokens?: number; zeroCostOnly?: boolean}): Promise<ModelTestResult> {
    const key = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
    if (!key) throw new ModelValidationError(404, "Key not found");

    const model = db.select().from(providerModels).where(and(eq(providerModels.apiKeyId, key.id), eq(providerModels.modelId, modelId))).get();
    if (!model) throw new ModelValidationError(404, "Model not found for this key");

    const zeroCostOnly = options?.zeroCostOnly === true;
    if (zeroCostOnly && (!['openrouter','opencode-zen'].includes(key.providerId) || model.pricingClassification !== 'free' || model.inputPrice !== 0 || model.outputPrice !== 0 || model.supportsText !== true || model.endpointProtocol !== 'chat_completions')) {
      throw new ModelValidationError(409, 'NO SUITABLE ZERO-COST MODEL AVAILABLE');
    }
    const adapter = createAdapter(key.providerId, key.id, key.baseUrl || undefined);
    const testResult = await adapter.testModel(
      modelId,
      options?.prompt || "Say hello in one sentence.",
      options?.maxTokens || 50,
      { zeroCostOnly },
    );
    const now = new Date().toISOString();
    let quota: NormalizedQuotaInfo | null = null;
    let observedUsagePersisted = false;
    let testHistoryPersisted = false;

    if (adapter.getQuota) {
      try {
        quota = await adapter.getQuota();
      } catch {
        quota = null;
      }
    }

    let providerMetadata: import('@ntk/shared').OpenRouterKeyData | null = null;
    let providerKeyDataPersisted = false;
    if (key.providerId === 'openrouter') {
      try {
        // getQuota fetched the single post-generation /key response; this
        // accessor uses that adapter cache and makes no additional request.
        providerMetadata = persistProviderKeyData(key.id, key.providerId, await adapter.getKeyData?.());
        providerKeyDataPersisted = providerMetadata !== null;
        if (quota) {
          db.transaction(tx => {
            tx.insert(quotaSnapshots).values({ id: uuidv4(), apiKeyId: key.id, ...quota, timestamp: now }).run();
            tx.update(apiKeys).set({ requestsRemaining: quota!.requestsRemaining, quotaRemaining: quota!.requestsRemaining,
              quotaResetAt: quota!.requestResetAt, updatedAt: now }).where(eq(apiKeys.id, key.id)).run();
          });
        }
      } catch { providerKeyDataPersisted = false; }
    }

    const estimatedCost = model.pricingClassification === 'unknown' ? null : calculateCost(
      model.inputPrice,
      model.outputPrice,
      testResult.inputTokens,
      testResult.outputTokens,
    );
    const normalizedError = safeNormalizedError(testResult.error, adapter);
    if (normalizedError && key.providerId === "opencode-zen") {
      const httpStatus = testResult.error?.match(/HTTP\s+(\d{3})/)?.[1];
      if (httpStatus) normalizedError.httpStatus = Number(httpStatus);
      if (httpStatus === "403") normalizedError.message = "This credential cannot access this model (HTTP 403)";
      if (httpStatus === "401") normalizedError.message = "Invalid or revoked API key (HTTP 401)";
      if (httpStatus === "402") normalizedError.message = "Billing is required by the provider (HTTP 402)";
    }

    if (testResult.inputTokens !== null || testResult.outputTokens !== null) {
      try {
        recordUsage({
          apiKeyId: key.id,
          projectId: key.projectId || null,
          providerId: key.providerId,
          modelId: modelId,
          pricingClassification: model.pricingClassification as PricingClassification,
          inputTokens: testResult.inputTokens ?? 0,
          outputTokens: testResult.outputTokens ?? 0,
          totalTokens: testResult.totalTokens ?? 0,
          responseTimeMs: testResult.responseTimeMs,
          status: testResult.ok ? "success" : "error",
          errorMessage: testResult.ok ? null : safeErrorMessage(testResult.error || "Generation failed"),
          source: "ntk_tester_observed",
          actualModelId: testResult.actualModelId ?? null,
          providerReportedCost: testResult.providerReportedCost ?? null,
          // Persisted pricing drives the shared deterministic cost function.
          model: {
            inputPricePerMillionTokens: model.inputPrice ?? null,
            outputPricePerMillionTokens: model.outputPrice ?? null,
          } as any,
        });
        observedUsagePersisted = true;
      } catch {
        observedUsagePersisted = false;
      }
    }

    try {
      db.insert(apiTests).values({
        id: uuidv4(),
        apiKeyId: key.id,
        providerId: key.providerId,
        projectId: key.projectId || null,
        testType: "generation",
        model: modelId,
        status: testResult.ok ? "pass" : "fail",
        statusLabel: testResult.ok ? `Generation test passed (${modelId})` : "Generation test failed",
        message: testResult.ok ? (testResult.response || null) : safeErrorMessage(testResult.error || "Generation failed"),
        technicalDetail: testResult.ok ? null : testResult.diagnostics ? JSON.stringify(testResult.diagnostics) : safeErrorMessage(testResult.error || "Generation failed"),
        rateLimitHeaders: testResult.diagnostics ? JSON.stringify(testResult.diagnostics.rateLimitHeaders) : null,
        responseTimeMs: testResult.responseTimeMs,
        inputTokens: testResult.inputTokens ?? null,
        outputTokens: testResult.outputTokens ?? null,
        totalTokens: testResult.totalTokens ?? null,
        estimatedCost,
        actualModelId: testResult.actualModelId ?? null,
        providerReportedCost: testResult.providerReportedCost ?? null,
        timestamp: now,
      }).run();
      testHistoryPersisted = true;
    } catch {
      testHistoryPersisted = false;
    }

    if (testResult.ok) {
      try {
        db.update(providerModels).set({
          accessClassification: "verified_generation",
          availabilitySource: "verified_generation",
        }).where(and(eq(providerModels.apiKeyId, key.id), eq(providerModels.modelId, modelId))).run();
      } catch {
        // Persistence is reported through the canonical result flags.
      }
    }

    const response: ModelTestResult = {
      ...(testResult.diagnostics ? { diagnostics: testResult.diagnostics } : {}),
      keyId: key.id,
      providerId: key.providerId,
      modelId: modelId,
      ok: testResult.ok,
      responsePreview: testResult.response?.slice(0, 200) || null,
      responseTimeMs: testResult.responseTimeMs,
      inputTokens: testResult.inputTokens,
      outputTokens: testResult.outputTokens,
      totalTokens: testResult.totalTokens,
      estimatedCost,
      actualModelId: testResult.actualModelId ?? null,
      providerReportedCost: testResult.providerReportedCost ?? null,
      providerKeyData: providerMetadata,
      providerKeyDataPersisted,
      pricingClassification: model.pricingClassification as PricingClassification,
      quota,
      error: normalizedError,
      observedUsagePersisted,
      testHistoryPersisted,
    };
    return response;
}
