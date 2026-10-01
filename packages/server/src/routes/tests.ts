import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db, apiTests, apiKeys, providerModels, eq, and, sql, desc } from "@ntk/db";
import { createAdapter } from "../providers/adapter-factory.js";
import { sanitizeProviderErrorDetail } from "@ntk/shared";

export const testsRouter = Router();

/**
 * Bounded, secret-redacted error text for responses and persistence. Provider
 * bodies must never be returned or stored raw; local programming errors keep
 * their (redacted) message because it is the useful diagnostic.
 */
function safeErrorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : error ? String(error) : "";
  return sanitizeProviderErrorDetail(raw) || "Request failed";
}

// GET / - List test history with filters and enrichment
testsRouter.get("/", (req, res) => {
  try {
    const { provider, keyId, project, status, startDate, endDate } = req.query;

    let query = db.select().from(apiTests);
    const conditions: any[] = [];

    if (provider) conditions.push(eq(apiTests.providerId, provider as string));
    if (keyId) conditions.push(eq(apiTests.apiKeyId, keyId as string));
    if (project) conditions.push(eq(apiTests.projectId, project as string));
    if (status) conditions.push(eq(apiTests.status, status as string));
    if (startDate) {
      conditions.push(sql`${apiTests.timestamp} >= ${startDate as string}`);
    }
    if (endDate) {
      conditions.push(sql`${apiTests.timestamp} <= ${endDate as string}`);
    }

    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as any;
    }

    const rows = query.orderBy(desc(apiTests.timestamp)).all();

    // Enrich with key labels and model names
    const keys = db.select().from(apiKeys).all();
    const keyMap: Record<string, any> = {};
    for (const key of keys) {
      keyMap[key.id] = key;
    }

    const enriched = rows.map((row: any) => {
      const keyInfo = keyMap[row.apiKeyId] || {};
      return {
        id: row.id,
        apiKeyId: row.apiKeyId,
        providerId: row.providerId,
        providerName: keyInfo.friendlyName || row.providerId,
        keyLabel: keyInfo.friendlyName || "Unknown",
        projectId: row.projectId,
        testType: row.testType,
        model: row.model,
        modelName: row.model || "unknown",
        status: row.status,
        statusLabel: row.statusLabel,
        message: row.message,
        technicalDetail: row.technicalDetail,
        responseTimeMs: row.responseTimeMs,
        responseTime: row.responseTimeMs,
        totalTokens: null,
        createdAt: row.timestamp,
        timestamp: row.timestamp,
      };
    });

    res.json(enriched);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorText(err) });
  }
});

// POST /run - Run a test
testsRouter.post("/run", async (req, res) => {
  try {
    const { keyId, modelId, prompt, maxTokens, testType } = req.body;

    if (!keyId || !modelId) {
      return res.status(400).json({ error: "keyId and modelId are required" });
    }

    const key = db.select().from(apiKeys).where(eq(apiKeys.id, keyId)).get();
    if (!key) {
      return res.status(404).json({ error: "Key not found" });
    }

    const adapter = createAdapter(key.providerId, key.id, key.baseUrl || undefined);
    const result = await adapter.testModel(
      modelId,
      prompt || "Say hello in one sentence.",
      maxTokens || 50
    );

    const testId = uuidv4();
    const now = new Date().toISOString();
    const testRecord = {
      id: testId,
      apiKeyId: keyId,
      providerId: key.providerId,
      projectId: key.projectId || null,
      testType: testType || "chat",
      model: modelId,
      status: result.ok ? "pass" : "fail",
      statusLabel: result.ok ? "Passed" : "Failed",
      message: result.response || null,
      technicalDetail: safeErrorText(result.error),
      responseTimeMs: result.responseTimeMs || null,
      timestamp: now,
    };

    db.insert(apiTests).values(testRecord).run();

    res.json({
      ...testRecord,
      providerName: key.friendlyName || key.providerId,
      modelName: modelId,
      responseTime: result.responseTimeMs,
      totalTokens: result.totalTokens || null,
      createdAt: now,
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorText(err) });
  }
});

// GET /stats - Get test statistics
testsRouter.get("/stats", (_req, res) => {
  try {
    const rows = db.select().from(apiTests).all();

    const total = rows.length;
    const passed = rows.filter((r: any) => r.status === "pass").length;
    const failed = rows.filter((r: any) => r.status === "fail").length;
    const avgResponseTime =
      total > 0
        ? Math.round(rows.reduce((sum: number, r: any) => sum + (r.responseTimeMs || 0), 0) / total)
        : 0;

    const byProvider: Record<string, number> = {};
    for (const row of rows) {
      byProvider[row.providerId] = (byProvider[row.providerId] || 0) + 1;
    }

    res.json({
      total,
      passed,
      failed,
      passRate: total > 0 ? Math.round((passed / total) * 100) : 0,
      avgResponseTime,
      avgResponseTimeMs: avgResponseTime,
      byProvider,
    });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorText(err) });
  }
});
