import { v4 as uuidv4 } from "uuid";
import { db, apiKeys, providerModels, apiTests, quotaSnapshots, usageRecords, providerKeyData, eq, like, and } from "@ntk/db";
import { persistProviderKeyData } from "../services/provider-key-data.js";
import { createAdapter } from "../providers/adapter-factory.js";
import { selectGenerationTokenModel, NO_TESTABLE_MODEL_REASON } from "../services/model-selection.js";
import { calculateCost, createEmptyApiKeyTestResult, errorToStatus } from "@ntk/shared";
import type { ApiKeyStatus, ApiKeyTestResult, ModelTestResult, NormalizedProviderError, NormalizedQuotaInfo } from "@ntk/shared";

function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const status = raw.match(/HTTP\s+(\d{3})/i)?.[1];
  const lower = raw.toLowerCase();
  const helpful = ["Invalid or revoked API key", "Gemini API is not enabled for this project", "This Gemini credential has a project, key restriction, or permission issue", "Provider rate limit reached"];
  const category = helpful.find(message => raw.includes(message));
  if (category) return category + (status ? " (HTTP " + status + ")" : "");
  if (status) return `Provider request failed with HTTP ${status}`;
  if (lower.includes("timeout")) return "Provider request timed out";
  if (lower.includes("401") || lower.includes("403") || lower.includes("unauthorized")) return "Authentication failed";
  if (lower.includes("429") || lower.includes("rate limit")) return "Rate limit exceeded";
  if (lower.includes("quota") || lower.includes("limit exceeded")) return "Provider quota exceeded";
  return "Provider request failed";
}

function safeNormalizedError(error: unknown, adapter?: { normalizeError(error: unknown): NormalizedProviderError }): NormalizedProviderError | null {
  if (!error) return null;
  const normalized = adapter?.normalizeError(error);
  if (normalized) return { ...normalized, message: safeErrorMessage(error) };
  return { code: "unknown", message: safeErrorMessage(error), retryable: false };
}

export async function testKey(row: any, mode: "lightweight" | "full"): Promise<ApiKeyTestResult> {
  const id = row.id;
  const adapter = createAdapter(row.providerId, id, row.baseUrl || undefined);
  const now = new Date().toISOString();
  const result = createEmptyApiKeyTestResult(id, row.providerId);
  result.testedAt = now;
  const errors: string[] = [];

  let authResult: import("../providers/provider-adapter.js").AuthTestResult;
  try {
    authResult = await adapter.testAuthentication();
  } catch (error) {
    authResult = { ok: false, error: safeErrorMessage(error) };
  }
  result.auth = { ...authResult, error: authResult.ok ? undefined : safeErrorMessage(authResult.error) };
  if (!authResult.ok) errors.push(result.auth.error || "Authentication failed");

  let discoveredModels: import("@ntk/shared").NormalizedModel[] = [];
  let modelsError: string | undefined;
  if (authResult.ok) {
    try {
      const modelsResult = await adapter.listModels();
      discoveredModels = modelsResult.models;
      modelsError = modelsResult.error;
      if (modelsError) errors.push(safeErrorMessage(modelsError));
    } catch (error) {
      modelsError = safeErrorMessage(error);
      errors.push(modelsError);
    }
  } else {
    modelsError = result.auth.error;
  }

  let freeCount = 0;
  let paidCount = 0;
  let unknownCount = 0;
  for (const model of discoveredModels) {
    const classification = model.pricingClassification || "unknown";
    if (classification === "free") freeCount++;
    else if (classification === "paid") paidCount++;
    else unknownCount++;
  }
  result.models = {
    count: discoveredModels.length,
    freeCount,
    paidCount,
    unknownCount,
    error: modelsError,
  };

  let modelsPersisted = false;
  if (authResult.ok && !modelsError) {
    try {
      const priorModels = db.select().from(providerModels).where(eq(providerModels.apiKeyId, id)).all();
      db.transaction((tx) => {
        tx.delete(providerModels).where(eq(providerModels.apiKeyId, id)).run();
        for (const model of discoveredModels) {
          const classification = model.pricingClassification || "unknown";
          tx.insert(providerModels).values({
            id: uuidv4(),
            providerId: row.providerId,
            apiKeyId: id,
            modelId: model.modelId,
            modelName: model.modelName,
            pricingClassification: classification,
            isFree: classification === "free",
            inputPrice: model.inputPricePerMillionTokens,
            outputPrice: model.outputPricePerMillionTokens,
            contextLength: model.contextLength,
            maxOutputTokens: model.maxOutputTokens,
            supportsText: model.supportsText,
            supportsVision: model.supportsVision,
            supportsAudioInput: model.supportsAudioInput,
            supportsAudioOutput: model.supportsAudioOutput,
            supportsTools: model.supportsTools,
            supportsEmbeddings: model.supportsEmbeddings,
            supportsImageGeneration: model.supportsImageGeneration,
            supportsStructuredOutput: model.supportsStructuredOutput,
            endpointProtocol: model.endpointProtocol,
            available: model.available,
            lastCheckedAt: model.lastCheckedAt,
            accessClassification: priorModels.find(p => p.modelId === model.modelId && p.endpointProtocol === model.endpointProtocol && p.accessClassification === "verified_generation") ? "verified_generation" : model.accessClassification,
            availabilitySource: priorModels.find(p => p.modelId === model.modelId && p.endpointProtocol === model.endpointProtocol && p.accessClassification === "verified_generation") ? "verified_generation" : model.availabilitySource,
          }).run();
        }
        tx.update(apiKeys).set({
          freeModelCount: freeCount,
          paidModelCount: paidCount,
          unknownModelCount: unknownCount,
        }).where(eq(apiKeys.id, id)).run();
      });
      modelsPersisted = true;
    } catch (error) {
      errors.push("Model inventory persistence failed");
      console.error("Model inventory persistence failed:", safeErrorMessage(error));
    }
  }

  let quota: NormalizedQuotaInfo | null = null;
  let quotaPersisted = false;
  if (authResult.ok && adapter.getQuota) {
    try {
      quota = await adapter.getQuota();
      if (quota) {
        db.insert(quotaSnapshots).values({
          id: uuidv4(),
          apiKeyId: id,
          requestsRemaining: quota.requestsRemaining,
          requestsLimit: quota.requestsLimit,
          tokensRemaining: quota.tokensRemaining,
          tokensLimit: quota.tokensLimit,
          creditsRemaining: quota.creditsRemaining,
          currency: quota.currency,
          requestResetAt: quota.requestResetAt,
          tokenResetAt: quota.tokenResetAt,
          retryAfterSeconds: quota.retryAfterSeconds,
          replenishmentMode: quota.replenishmentMode,
          quotaRemaining: quota.requestsRemaining,
          quotaResetAt: quota.requestResetAt || quota.tokenResetAt,
          dailyLimit: quota.requestsLimit,
          timestamp: now,
        }).run();
        db.update(apiKeys).set({
          quotaRemaining: quota.requestsRemaining,
          quotaResetAt: quota.requestResetAt || quota.tokenResetAt,
          requestsRemaining: quota.requestsRemaining,
        }).where(eq(apiKeys.id, id)).run();
        quotaPersisted = true;
      }
    } catch (error) {
      errors.push("Quota collection or persistence failed");
      console.error("Quota collection or persistence failed:", safeErrorMessage(error));
    }
  }
  result.quota = quota;

  let providerKeyDataPersisted = false;
  if (authResult.ok && adapter.getKeyData) {
    try {
      const keyData = await adapter.getKeyData();
      if (keyData) {
        result.providerKeyData = persistProviderKeyData(id, row.providerId, keyData);
        providerKeyDataPersisted = result.providerKeyData !== null;
      }
    } catch (error) {
      errors.push("Provider key data persistence failed");
      console.error("Provider key data persistence failed:", safeErrorMessage(error));
    }
  }

  let usagePersisted = false;
  let generationHistoryPersisted = false;
  let testHistoryPersisted = false;
  if (mode === "full" && authResult.ok && discoveredModels.length > 0) {
    // Safety-first target selection: only a model whose endpoint protocol the
    // generic tester can actually drive is picked (e.g. never a Zen
    // systemone/google/unknown model). If none qualifies, generation is
    // SKIPPED — that is not a key failure.
    const testModel = selectGenerationTokenModel(discoveredModels);
    if (!testModel) {
      result.chat = {
        ok: false,
        response: "",
        inputTokens: undefined,
        outputTokens: undefined,
        totalTokens: undefined,
        responseTimeMs: 0,
        skipped: true,
        skipReason: NO_TESTABLE_MODEL_REASON,
      };
      try {
        db.insert(apiTests).values({
          id: uuidv4(),
          apiKeyId: id,
          providerId: row.providerId,
          projectId: row.projectId || null,
          testType: "generation",
          status: "skip",
          statusLabel: NO_TESTABLE_MODEL_REASON,
          message: null,
          technicalDetail: null,
          timestamp: now,
        }).run();
        generationHistoryPersisted = true;
      } catch (error) {
        errors.push("Generation history persistence failed");
        console.error("Generation history persistence failed:", safeErrorMessage(error));
      }
    } else {
    let genResult;
    try {
      // GPT-OSS counts internal reasoning in the cap; leave room for a tiny answer.
      genResult = await adapter.testModel(testModel.modelId,
        row.providerId === "groq" ? "Reply with exactly: NTK LIVE OK" : "Say hello in one word.",
        row.providerId === "groq" ? 128 : 20);
      // Generation headers are newer than the pre-generation quota probe.
      const generationQuota = genResult.quota ?? (adapter.getQuota ? await adapter.getQuota() : null);
      if (generationQuota) {
        quota = generationQuota;
        result.quota = quota;
        try {
          db.insert(quotaSnapshots).values({
            id: uuidv4(), apiKeyId: id,
            requestsRemaining: quota.requestsRemaining, requestsLimit: quota.requestsLimit,
            tokensRemaining: quota.tokensRemaining, tokensLimit: quota.tokensLimit,
            creditsRemaining: quota.creditsRemaining, currency: quota.currency,
            requestResetAt: quota.requestResetAt, tokenResetAt: quota.tokenResetAt,
            retryAfterSeconds: quota.retryAfterSeconds, replenishmentMode: quota.replenishmentMode,
            quotaRemaining: quota.requestsRemaining, quotaResetAt: quota.requestResetAt,
            dailyLimit: quota.requestsLimit, timestamp: new Date().toISOString(),
          }).run();
          db.update(apiKeys).set({
            requestsRemaining: quota.requestsRemaining, quotaRemaining: quota.requestsRemaining,
            quotaResetAt: quota.requestResetAt,
          }).where(eq(apiKeys.id, id)).run();
          quotaPersisted = true;
        } catch {
          errors.push("Generation quota persistence failed");
        }
      }
      const inputTokens = genResult.inputTokens ?? undefined;
      const outputTokens = genResult.outputTokens ?? undefined;
      const totalTokens = genResult.totalTokens ?? undefined;
      const estimatedCost = row.providerId === 'openrouter' && testModel.pricingClassification === 'unknown' ? null : calculateCost(
        testModel.inputPricePerMillionTokens,
        testModel.outputPricePerMillionTokens,
        genResult.inputTokens,
        genResult.outputTokens,
      );
      result.chat = {
        ok: genResult.ok,
        response: genResult.response || "",
        inputTokens,
        outputTokens,
        totalTokens,
        responseTimeMs: genResult.responseTimeMs,
        error: genResult.ok ? undefined : safeErrorMessage(genResult.error || "Generation failed"),
      };
      if (!genResult.ok) errors.push(result.chat.error || "Generation failed");

      if (genResult.inputTokens !== null || genResult.outputTokens !== null) {
        try {
          db.insert(usageRecords).values({
            id: uuidv4(),
            apiKeyId: id,
            projectId: row.projectId || null,
            providerId: row.providerId,
            modelId: testModel.modelId,
            pricingClassification: testModel.pricingClassification || "unknown",
            inputTokens: genResult.inputTokens ?? 0,
            outputTokens: genResult.outputTokens ?? 0,
            totalTokens: genResult.totalTokens ?? 0,
            estimatedCost,
            actualModelId: genResult.actualModelId ?? null,
            providerReportedCost: genResult.providerReportedCost ?? null,
            responseTimeMs: genResult.responseTimeMs,
            status: genResult.ok ? "success" : "error",
            errorMessage: genResult.ok ? null : safeErrorMessage(genResult.error || "Generation failed"),
            source: "ntk_tester_observed",
            timestamp: now,
          }).run();
          usagePersisted = true;
        } catch (error) {
          errors.push("Usage persistence failed");
          console.error("Usage persistence failed:", safeErrorMessage(error));
        }
      }

      try {
        db.insert(apiTests).values({
          id: uuidv4(),
          apiKeyId: id,
          providerId: row.providerId,
          projectId: row.projectId || null,
          testType: "generation",
          model: testModel.modelId,
          status: genResult.ok ? "pass" : "fail",
          statusLabel: genResult.ok ? `Generation test passed (${testModel.modelId})` : "Generation test failed",
          message: genResult.ok ? (genResult.response || null) : safeErrorMessage(genResult.error || "Generation failed"),
          technicalDetail: genResult.ok ? null : safeErrorMessage(genResult.error || "Generation failed"),
          responseTimeMs: genResult.responseTimeMs,
          inputTokens: genResult.inputTokens ?? null,
          outputTokens: genResult.outputTokens ?? null,
          totalTokens: genResult.totalTokens ?? null,
          estimatedCost,
          actualModelId: genResult.actualModelId ?? null,
          providerReportedCost: genResult.providerReportedCost ?? null,
          timestamp: now,
        }).run();
      } catch (error) {
        errors.push("Generation history persistence failed");
        console.error("Generation history persistence failed:", safeErrorMessage(error));
      }
      if (db.select().from(apiTests).where(eq(apiTests.apiKeyId, id)).all().length > 0) {
        generationHistoryPersisted = true;
      }

      if (genResult.ok) {
        try {
          db.update(providerModels).set({
            accessClassification: "verified_generation",
            availabilitySource: "verified_generation",
          }).where(and(eq(providerModels.apiKeyId, id), eq(providerModels.modelId, testModel.modelId))).run();
        } catch (error) {
          errors.push("Verified model access persistence failed");
          console.error("Verified model access persistence failed:", safeErrorMessage(error));
        }
      }

      const normalizedError = safeNormalizedError(genResult.error, adapter);
      result.modelsTested = [{
        keyId: id,
        providerId: row.providerId,
        modelId: testModel.modelId,
        ok: genResult.ok,
        responsePreview: (genResult.response || "").slice(0, 200) || null,
        responseTimeMs: genResult.responseTimeMs,
        inputTokens: genResult.inputTokens ?? null,
        outputTokens: genResult.outputTokens ?? null,
        totalTokens: genResult.totalTokens ?? null,
        estimatedCost,
        actualModelId: genResult.actualModelId ?? null,
        providerReportedCost: genResult.providerReportedCost ?? null,
        pricingClassification: testModel.pricingClassification || "unknown",
        quota,
        error: normalizedError,
        observedUsagePersisted: usagePersisted,
        testHistoryPersisted: generationHistoryPersisted,
      } satisfies ModelTestResult];
    } catch (error) {
      result.chat = {
        ok: false,
        response: "",
        inputTokens: undefined,
        outputTokens: undefined,
        totalTokens: undefined,
        responseTimeMs: 0,
        error: safeErrorMessage(error),
      };
      const chatError = safeErrorMessage(error);
      errors.push(chatError);
    }
    }
  }

  let status: ApiKeyStatus;
  if (!authResult.ok) status = errorToStatus(result.auth.error || "unknown_error");
  // A SKIPPED generation (no generically testable model) is not a key failure.
  else if (result.chat && !result.chat.ok && !result.chat.skipped) status = errorToStatus(result.chat.error || "unknown_error");
  else if (!modelsPersisted) status = "unknown_error";
  else status = "operational";
  result.status = status;
  result.errors = errors;

  db.update(apiKeys).set({
    status,
    lastTestedAt: now,
    lastSuccessfulTestAt: status === "operational" ? now : row.lastSuccessfulTestAt,
    freeModelCount: modelsPersisted ? freeCount : row.freeModelCount,
    paidModelCount: modelsPersisted ? paidCount : row.paidModelCount,
    unknownModelCount: modelsPersisted ? unknownCount : row.unknownModelCount,
    updatedAt: now,
  }).where(eq(apiKeys.id, id)).run();

  try {
    db.insert(apiTests).values({
      id: uuidv4(),
      apiKeyId: id,
      providerId: row.providerId,
      projectId: row.projectId || null,
      testType: "auth",
      status: authResult.ok ? "pass" : "fail",
      statusLabel: authResult.ok ? "Authentication successful" : "Authentication failed",
      message: authResult.ok ? null : safeErrorMessage(authResult.error || "Authentication failed"),
      technicalDetail: authResult.diagnostics ? JSON.stringify(authResult.diagnostics) : authResult.ok ? null : safeErrorMessage(authResult.error || "Authentication failed"),
      timestamp: now,
    }).run();
    testHistoryPersisted = true;
  } catch (error) {
    errors.push("Authentication history persistence failed");
    console.error("Authentication history persistence failed:", safeErrorMessage(error));
  }
  result.persisted = {
    providerKeyDataPersisted,
    modelsPersisted,
    testHistoryPersisted,
    usagePersisted,
    quotaPersisted,
  };
  return result;
}
