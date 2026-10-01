import { Router } from "express";
import { db, usageRecords, eq, and, sql } from "@ntk/db";

export const usageRouter = Router();

// GET / - Get usage stats with filters
usageRouter.get("/", (req, res) => {
  try {
    const { project, provider, startDate, endDate, keyId } = req.query;

    let query = db.select().from(usageRecords);
    const conditions: any[] = [];

    if (project) conditions.push(eq(usageRecords.projectId, project as string));
    if (provider) conditions.push(eq(usageRecords.providerId, provider as string));
    if (keyId) conditions.push(eq(usageRecords.apiKeyId, keyId as string));
    if (startDate) {
      conditions.push(sql`${usageRecords.timestamp} >= ${startDate as string}`);
    }
    if (endDate) {
      conditions.push(sql`${usageRecords.timestamp} <= ${endDate as string}`);
    }

    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as any;
    }

    const rows = query.all();

    const totalRequests = rows.length;
    const totalInputTokens = rows.reduce((sum: number, r: any) => sum + (r.inputTokens || 0), 0);
    const totalOutputTokens = rows.reduce((sum: number, r: any) => sum + (r.outputTokens || 0), 0);
    const totalTokens = rows.reduce((sum: number, r: any) => sum + (r.totalTokens || 0), 0);
    const avgResponseTime =
      totalRequests > 0
        ? Math.round(rows.reduce((sum: number, r: any) => sum + (r.responseTimeMs || 0), 0) / totalRequests)
        : 0;

    const byProvider: Record<string, { requests: number; tokens: number }> = {};
    for (const row of rows) {
      if (!byProvider[row.providerId]) {
        byProvider[row.providerId] = { requests: 0, tokens: 0 };
      }
      byProvider[row.providerId].requests++;
      byProvider[row.providerId].tokens += row.totalTokens || 0;
    }

    res.json({
      totalRequests,
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      avgResponseTimeMs: avgResponseTime,
      byProvider,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /chart - Get chart data (daily breakdown)
usageRouter.get("/chart", (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    let query = db.select().from(usageRecords);
    const conditions: any[] = [];

    if (startDate) {
      conditions.push(sql`${usageRecords.timestamp} >= ${startDate as string}`);
    }
    if (endDate) {
      conditions.push(sql`${usageRecords.timestamp} <= ${endDate as string}`);
    }

    if (conditions.length > 0) {
      query = query.where(and(...conditions)) as any;
    }

    const rows = query.all();

    const dailyData: Record<string, { requests: number; tokens: number; avgResponseTime: number }> = {};

    for (const row of rows) {
      const day = row.timestamp?.substring(0, 10) || "unknown";
      if (!dailyData[day]) {
        dailyData[day] = { requests: 0, tokens: 0, avgResponseTime: 0 };
      }
      dailyData[day].requests++;
      dailyData[day].tokens += row.totalTokens || 0;
      dailyData[day].avgResponseTime += row.responseTimeMs || 0;
    }

    // Calculate averages
    for (const day of Object.keys(dailyData)) {
      if (dailyData[day].requests > 0) {
        dailyData[day].avgResponseTime = Math.round(
          dailyData[day].avgResponseTime / dailyData[day].requests
        );
      }
    }

    const chartData = Object.entries(dailyData)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, data]) => ({ date, ...data }));

    res.json(chartData);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /by-project - Get usage grouped by project
usageRouter.get("/by-project", (_req, res) => {
  try {
    const rows = db.select().from(usageRecords).all();

    const byProject: Record<string, { requests: number; tokens: number; providers: Record<string, number> }> = {};

    for (const row of rows) {
      const project = row.projectId || "default";
      if (!byProject[project]) {
        byProject[project] = { requests: 0, tokens: 0, providers: {} };
      }
      byProject[project].requests++;
      byProject[project].tokens += row.totalTokens || 0;
      byProject[project].providers[row.providerId] =
        (byProject[project].providers[row.providerId] || 0) + 1;
    }

    const result = Object.entries(byProject).map(([projectId, data]) => ({
      projectId,
      ...data,
    }));

    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
