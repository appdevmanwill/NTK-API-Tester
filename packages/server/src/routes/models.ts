import { testStoredModel, ModelValidationError } from "../services/model-validation.js";
﻿import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db, apiKeys, providerModels, eq } from "@ntk/db";
import { createAdapter } from "../providers/adapter-factory.js";
import type { ModelRefreshResponse, PricingClassification } from "@ntk/shared";

export const modelsRouter = Router();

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

function modelValues(key: any, model: any, lastCheckedAt: string) {
  const classification: PricingClassification = model.pricingClassification || "unknown";
  return {
    id: uuidv4(),
    providerId: model.providerId || key.providerId,
    apiKeyId: key.id,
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
    lastCheckedAt,
    accessClassification: model.accessClassification || "listed_not_verified",
    availabilitySource: model.availabilitySource || "provider_catalog",
  };
}

/** Serialize a persisted provider_models row to its API DTO. */
function toModelDto(row: any) {
  return {
    ...row,
    inputPricePerMillionTokens: row.inputPrice ?? null,
    outputPricePerMillionTokens: row.outputPrice ?? null,
  };
}

modelsRouter.get("/", (_req, res) => {
  try {
    res.json(db.select().from(providerModels).all().map((row: any) => toModelDto(row)));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

modelsRouter.get("/key/:keyId", (req, res) => {
  try {
    const rows = db.select().from(providerModels).where(eq(providerModels.apiKeyId, req.params.keyId)).all();
    res.json(rows.map((row: any) => toModelDto(row)));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

modelsRouter.post("/key/:keyId/refresh", async (req, res) => {
  try {
    const key = db.select().from(apiKeys).where(eq(apiKeys.id, req.params.keyId)).get();
    if (!key) return res.status(404).json({ error: "Key not found" });

    const adapter = createAdapter(key.providerId, key.id, key.baseUrl || undefined);
    const discovered = await adapter.listModels();
    if (discovered.error || discovered.models.length === 0) {
      return res.status(500).json({ error: safeErrorMessage(discovered.error || "Provider returned no models") });
    }

    const now = new Date().toISOString();
    const previous = db.select().from(providerModels).where(eq(providerModels.apiKeyId, key.id)).all();
    const values = discovered.models.map(model => {
      const value = modelValues(key, model, now);
      if (previous.some(prior => prior.modelId === model.modelId && prior.endpointProtocol === model.endpointProtocol && prior.accessClassification === "verified_generation")) {
        value.accessClassification = "verified_generation"; value.availabilitySource = "verified_generation";
      }
      return value;
    });
    let freeCount = 0;
    let paidCount = 0;
    let unknownCount = 0;
    for (const model of discovered.models) {
      if (model.pricingClassification === "free") freeCount++;
      else if (model.pricingClassification === "paid") paidCount++;
      else unknownCount++;
    }

    try {
      db.transaction((tx) => {
        tx.delete(providerModels).where(eq(providerModels.apiKeyId, key.id)).run();
        if (values.length > 0) tx.insert(providerModels).values(values).run();
        tx.update(apiKeys).set({
          freeModelCount: freeCount,
          paidModelCount: paidCount,
          unknownModelCount: unknownCount,
          updatedAt: now,
        }).where(eq(apiKeys.id, key.id)).run();
      });
    } catch (error) {
      return res.status(500).json({ error: "Model inventory persistence failed" });
    }

    const refreshed = db.select().from(providerModels).where(eq(providerModels.apiKeyId, key.id)).all();
    const response: ModelRefreshResponse = {
      models: refreshed.map((row: any) => toModelDto(row)),
      counts: { free: freeCount, paid: paidCount, unknown: unknownCount, total: discovered.models.length },
      refreshedAt: now,
    };
    res.json(response);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

modelsRouter.post("/key/:keyId/test/:modelId", async (req, res) => {
  try { res.json(await testStoredModel(req.params.keyId, req.params.modelId, req.body)); }
  catch (error) { res.status(error instanceof ModelValidationError ? error.httpStatus : 500).json({error: safeErrorMessage(error)}); }
});

modelsRouter.get("/key/:keyId/free", (req, res) => {
  try {
    const rows = db.select().from(providerModels).where(eq(providerModels.apiKeyId, req.params.keyId)).all();
    res.json(rows.filter((row: any) => row.pricingClassification === "free").map((row: any) => toModelDto(row)));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

modelsRouter.get("/key/:keyId/paid", (req, res) => {
  try {
    const rows = db.select().from(providerModels).where(eq(providerModels.apiKeyId, req.params.keyId)).all();
    res.json(rows.filter((row: any) => row.pricingClassification === "paid").map((row: any) => toModelDto(row)));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});
