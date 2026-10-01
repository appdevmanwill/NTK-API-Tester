import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db, apiKeys, providerModels, usageRecords, apiTests, eq, and } from "@ntk/db";
import { createAdapter } from "../providers/adapter-factory.js";
import { calculateCost, errorToStatus } from "@ntk/shared";
import { selectModelByStrategy } from "../services/model-selection.js";
import { sanitizeProviderErrorDetail } from "@ntk/shared";
import type { ComparisonResult, CompareRequest } from "@ntk/shared";

export const compareRouter = Router();

/** Short, redacted error text safe to persist. */
function safeErrorDetail(error: unknown): string | null {
  if (!error) return null;
  const raw = error instanceof Error ? error.message : String(error);
  return sanitizeProviderErrorDetail(raw) || null;
}

// POST /run - Run comparison across multiple keys
compareRouter.post("/run", async (req, res) => {
  try {
    const body = req.body as CompareRequest;
    const { keyIds, prompt, modelPreference, explicitModelId } = body;

    if (!keyIds || !Array.isArray(keyIds) || keyIds.length === 0) {
      return res.status(400).json({ error: "keyIds array is required" });
    }

    if (!prompt) {
      return res.status(400).json({ error: "prompt is required" });
    }

    const CONCURRENCY_LIMIT = 5;
    const results: ComparisonResult[] = [];

    for (let i = 0; i < keyIds.length; i += CONCURRENCY_LIMIT) {
      const batch = keyIds.slice(i, i + CONCURRENCY_LIMIT);

      const batchResults = await Promise.allSettled(
        batch.map(async (keyId: string): Promise<ComparisonResult> => {
          const key = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
          if (!key) {
            return {
              keyId,
              providerId: "unknown",
              providerName: "Unknown",
              modelId: "",
              modelName: "",
              ok: false,
              responseTimeMs: 0,
              inputTokens: null,
              outputTokens: null,
              totalTokens: null,
              estimatedCost: null,
              pricingClassification: "unknown",
              error: "Key not found",
            };
          }

          const adapter = createAdapter(key.providerId, key.id, key.baseUrl || undefined);

          const dbModels = db
            .select()
            .from(providerModels)
            .where(eq(providerModels.apiKeyId, keyId))
            .all();

          const targetModel = selectModelByStrategy(
            dbModels.map((row: any) => ({
              modelId: row.modelId,
              modelName: row.modelName,
              pricingClassification: row.pricingClassification,
              inputPricePerMillionTokens: row.inputPrice ?? null,
              outputPricePerMillionTokens: row.outputPrice ?? null,
            })),
            modelPreference,
            explicitModelId,
          );

          if (!targetModel) {
            return {
              keyId,
              providerId: key.providerId,
              providerName: key.friendlyName || key.providerId,
              modelId: "",
              modelName: "",
              ok: false,
              responseTimeMs: 0,
              inputTokens: null,
              outputTokens: null,
              totalTokens: null,
              estimatedCost: null,
              pricingClassification: "unknown",
              error: "No models available matching strategy",
            };
          }

          const testResult = await adapter.testModel(targetModel.modelId, prompt, 200);

          const estimatedCost = calculateCost(
            targetModel.inputPricePerMillionTokens,
            targetModel.outputPricePerMillionTokens,
            testResult.inputTokens ?? 0,
            testResult.outputTokens ?? 0
          );

          const pricingClassification = targetModel.pricingClassification;
          const now = new Date().toISOString();

          // Persist usage record
          if (testResult.inputTokens !== null || testResult.outputTokens !== null) {
            try {
              db.insert(usageRecords)
                .values({
                  id: uuidv4(),
                  apiKeyId: keyId,
                  projectId: key.projectId || null,
                  providerId: key.providerId,
                  modelId: targetModel.modelId,
                  pricingClassification,
                  inputTokens: testResult.inputTokens ?? 0,
                  outputTokens: testResult.outputTokens ?? 0,
                  totalTokens: testResult.totalTokens ?? 0,
                  estimatedCost,
                  responseTimeMs: testResult.responseTimeMs,
                  status: testResult.ok ? "success" : "error",
                  errorMessage: safeErrorDetail(testResult.error),
                  timestamp: now,
                })
                .run();
            } catch {
              // Non-critical: usage persistence failure should not break comparison
            }
          }

          // Persist compare test history
          try {
            db.insert(apiTests)
              .values({
                id: uuidv4(),
                apiKeyId: keyId,
                providerId: key.providerId,
                projectId: key.projectId || null,
                testType: "compare",
                model: targetModel.modelId,
                status: testResult.ok ? "pass" : "fail",
                statusLabel: testResult.ok ? `Compare passed (${targetModel.modelId})` : "Compare failed",
                message: testResult.ok ? (testResult.response || null) : safeErrorDetail(testResult.error),
                technicalDetail: testResult.ok ? null : safeErrorDetail(testResult.error),
                responseTimeMs: testResult.responseTimeMs,
                inputTokens: testResult.inputTokens ?? null,
                outputTokens: testResult.outputTokens ?? null,
                totalTokens: testResult.totalTokens ?? null,
                estimatedCost,
                timestamp: now,
              })
              .run();
          } catch {
            // Non-critical: history persistence failure should not break comparison
          }

          // Verified generation upgrades access classification
          if (testResult.ok) {
            try {
              db.update(providerModels)
                .set({
                  accessClassification: "verified_generation",
                  availabilitySource: "verified_generation",
                })
                .where(and(eq(providerModels.apiKeyId, keyId), eq(providerModels.modelId, targetModel.modelId)))
                .run();
            } catch {
              // Non-critical
            }
          }

          const normalizedError = testResult.error
            ? {
                ...adapter.normalizeError(new Error(testResult.error)),
                message: safeErrorDetail(testResult.error) ?? testResult.error,
              }
            : null;

          return {
            keyId,
            providerId: key.providerId,
            providerName: key.friendlyName || key.providerId,
            modelId: targetModel.modelId,
            modelName: targetModel.modelName,
            ok: testResult.ok,
            response: testResult.response,
            responseTimeMs: testResult.responseTimeMs,
            inputTokens: testResult.inputTokens ?? null,
            outputTokens: testResult.outputTokens ?? null,
            totalTokens: testResult.totalTokens ?? null,
            estimatedCost,
            pricingClassification,
            error: normalizedError || testResult.error || null,
          };
        })
      );

      for (const result of batchResults) {
        if (result.status === "fulfilled") {
          results.push(result.value);
        } else {
          results.push({
            keyId: "unknown",
            providerId: "unknown",
            providerName: "Unknown",
            modelId: "",
            modelName: "",
            ok: false,
            responseTimeMs: 0,
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            estimatedCost: null,
            pricingClassification: "unknown",
            error: safeErrorDetail(result.reason) ?? "Unknown error",
          });
        }
      }
    }

    results.sort((a, b) => {
      if (a.ok && !b.ok) return -1;
      if (!a.ok && b.ok) return 1;
      return a.responseTimeMs - b.responseTimeMs;
    });

    res.json(results);
  } catch (err: any) {
    const status = errorToStatus(err?.code || "unknown");
    res.status(500).json({ error: safeErrorDetail(err) ?? "Comparison failed", status });
  }
});

