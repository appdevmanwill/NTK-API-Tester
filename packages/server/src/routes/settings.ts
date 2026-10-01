import { Router } from "express";
import { db, appSettings, eq } from "@ntk/db";

export const settingsRouter = Router();

const DEFAULT_ID = "default";

/** Map client field names to DB field names */
function normalizeIncoming(updates: any): Record<string, any> {
  const normalized: Record<string, any> = {};

  // Map client field names to DB field names
  if (updates.healthCheckEnabled !== undefined) normalized.healthCheckEnabled = updates.healthCheckEnabled;
  if (updates.healthCheckIntervalMinutes !== undefined) normalized.healthCheckIntervalMinutes = updates.healthCheckIntervalMinutes;
  if (updates.healthCheckInterval !== undefined) normalized.healthCheckIntervalMinutes = updates.healthCheckInterval;
  if (updates.defaultTimeoutMs !== undefined) normalized.defaultTimeoutMs = updates.defaultTimeoutMs;
  if (updates.testTimeout !== undefined) normalized.defaultTimeoutMs = updates.testTimeout;
  if (updates.maxConcurrentTests !== undefined) normalized.maxConcurrentTests = updates.maxConcurrentTests;
  if (updates.theme !== undefined) normalized.theme = updates.theme;
  if (updates.demoMode !== undefined) normalized.demoMode = updates.demoMode;

  return normalized;
}

/** Map DB field names to client field names for response */
function normalizeOutgoing(row: any): any {
  return {
    id: row.id,
    healthCheckEnabled: row.healthCheckEnabled,
    healthCheckIntervalMinutes: row.healthCheckIntervalMinutes,
    healthCheckInterval: row.healthCheckIntervalMinutes,
    defaultTimeoutMs: row.defaultTimeoutMs,
    testTimeout: row.defaultTimeoutMs,
    maxConcurrentTests: row.maxConcurrentTests,
    theme: row.theme,
    demoMode: row.demoMode,
  };
}

// GET / - Get current settings
settingsRouter.get("/", (_req, res) => {
  try {
    const row = db.select().from(appSettings).where(eq(appSettings.id, DEFAULT_ID)).get();
    if (!row) {
      return res.json(normalizeOutgoing({
        id: DEFAULT_ID,
        healthCheckEnabled: false,
        healthCheckIntervalMinutes: 60,
        defaultTimeoutMs: 30000,
        maxConcurrentTests: 3,
        theme: "system",
        demoMode: false,
      }));
    }
    res.json(normalizeOutgoing(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT / - Update settings
settingsRouter.put("/", (req, res) => {
  try {
    const updates = req.body;

    if (!updates || typeof updates !== "object") {
      return res.status(400).json({ error: "Settings object is required" });
    }

    const normalized = normalizeIncoming(updates);
    const existing = db.select().from(appSettings).where(eq(appSettings.id, DEFAULT_ID)).get();

    if (Object.keys(normalized).length === 0) {
      return res.status(400).json({ error: "No valid settings fields provided" });
    }

    if (existing) {
      db.update(appSettings)
        .set(normalized)
        .where(eq(appSettings.id, DEFAULT_ID))
        .run();
    } else {
      db.insert(appSettings)
        .values({
          id: DEFAULT_ID,
          ...normalized,
        })
        .run();
    }

    const row = db.select().from(appSettings).where(eq(appSettings.id, DEFAULT_ID)).get();
    res.json(normalizeOutgoing(row));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
