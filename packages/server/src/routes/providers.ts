import { validateConfiguredProviders } from "../services/provider-validation.js";
import { Router } from "express";
import { db, apiKeys, eq } from "@ntk/db";
import { PROVIDER_REGISTRY, type ProviderMetadata } from "@ntk/shared";

export const providersRouter = Router();
let validationRunning = false;
providersRouter.post("/validate", async (req, res) => {
  if (validationRunning) return res.status(409).json({error: "Provider validation is already running"});
  validationRunning = true;
  try { res.json(await validateConfiguredProviders(req.body?.includeFreeGeneration === true)); }
  catch { res.status(500).json({error: "Provider validation could not be completed"}); }
  finally { validationRunning = false; }
});

// GET / - List all providers
providersRouter.get("/", (_req, res) => {
  try {
    const rows = db.select().from(apiKeys).all();

    const keyCounts: Record<string, number> = {};
    for (const row of rows) {
      keyCounts[row.providerId] = (keyCounts[row.providerId] || 0) + 1;
    }

    const providers = PROVIDER_REGISTRY.map((p: ProviderMetadata) => ({
      ...p,
      savedKeys: keyCounts[p.id] || 0,
    }));

    res.json(providers);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /:id - Get provider details
providersRouter.get("/:id", (req, res) => {
  try {
    const provider = PROVIDER_REGISTRY.find((p: ProviderMetadata) => p.id === req.params.id);
    if (!provider) {
      return res.status(404).json({ error: "Provider not found" });
    }

    const rows = db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.providerId, req.params.id))
      .all();

    res.json({
      ...provider,
      savedKeys: rows.length,
      keys: rows.map((r: any) => ({
        id: r.id,
        friendlyName: r.friendlyName,
        status: r.status,
        lastTestedAt: r.lastTestedAt,
        lastSuccessfulTestAt: r.lastSuccessfulTestAt,
      })),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});