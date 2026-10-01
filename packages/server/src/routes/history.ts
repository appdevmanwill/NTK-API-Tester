import { Router } from "express";
import { db, apiTests, apiKeys, eq, sql, desc } from "@ntk/db";

export const historyRouter = Router();

// GET /recent - Get recent activity across all keys (for Dashboard sidebar)
historyRouter.get("/recent", (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;

    const rows = db
      .select()
      .from(apiTests)
      .orderBy(desc(apiTests.timestamp))
      .all()
      .slice(0, limit);

    // Enrich with key labels and provider names
    const keys = db.select().from(apiKeys).all();
    const keyMap: Record<string, any> = {};
    for (const key of keys) {
      keyMap[key.id] = key;
    }

    const enriched = rows.map((row: any) => {
      const keyInfo = keyMap[row.apiKeyId] || {};
      const status = row.status === "pass" ? "operational" : row.status === "fail" ? "failed" : row.status;

      // Calculate timeAgo
      const timestamp = new Date(row.timestamp);
      const now = new Date();
      const diffMs = now.getTime() - timestamp.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);
      let timeAgo: string;
      if (diffMins < 1) timeAgo = "just now";
      else if (diffMins < 60) timeAgo = `${diffMins}m ago`;
      else if (diffHours < 24) timeAgo = `${diffHours}h ago`;
      else timeAgo = `${diffDays}d ago`;

      return {
        id: row.id,
        status,
        message: `${row.testType || "test"} - ${row.model || "unknown model"}: ${row.statusLabel || row.status}`,
        detail: row.message || row.technicalDetail || null,
        timeAgo,
        timestamp: row.timestamp,
        providerId: row.providerId,
        keyLabel: keyInfo.friendlyName || "Unknown",
        providerName: keyInfo.providerId || row.providerId,
      };
    });

    res.json(enriched);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /resets - Get upcoming quota resets (for Dashboard sidebar)
historyRouter.get("/resets", (_req, res) => {
  try {
    const rows = db.select().from(apiKeys).all();

    const resets = rows
      .filter((row: any) => row.quotaResetAt)
      .map((row: any) => {
        const resetDate = new Date(row.quotaResetAt);
        const daysUntilReset = Math.max(
          0,
          Math.ceil((resetDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
        );
        const resetText = daysUntilReset === 0 ? "Today" : daysUntilReset === 1 ? "Tomorrow" : `In ${daysUntilReset} days`;

        return {
          keyId: row.id,
          providerId: row.providerId,
          providerName: row.friendlyName || row.providerId,
          resetAt: row.quotaResetAt,
          resetText,
          daysUntilReset,
          quotaPercent: row.quotaRemaining !== null ? Math.min(100, Math.max(0, row.quotaRemaining)) : null,
        };
      })
      .sort((a, b) => new Date(a.resetAt).getTime() - new Date(b.resetAt).getTime());

    res.json(resets);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
