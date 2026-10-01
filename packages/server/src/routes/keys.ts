import { testKey } from "../services/key-validation.js";
import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { db, apiKeys, eq, like, and } from "@ntk/db";
import { encryptApiKey, maskApiKey } from "../encryption.js";
import { acceptsUserBaseUrl, baseUrlRejectedMessage, validateCustomEndpointUrl } from "../providers/endpoint-policy.js";
import { createEmptyApiKeyTestResult } from "@ntk/shared";
import type { ApiKeyTestResult } from "@ntk/shared";

export const keysRouter = Router();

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

/** Serialize a stored key row to its API DTO (never includes encryptedKey). */
function toKeyDto(row: any) {
  const { encryptedKey, ...rest } = row;
  let tags: string[] = [];
  try {
    const parsed = rest.tags ? JSON.parse(rest.tags) : [];
    if (Array.isArray(parsed)) tags = parsed.map(String);
  } catch {
    tags = [];
  }
  return { ...rest, tags };
}

/**
 * Credential-redirection gate: only providers whose endpoint is legitimately
 * user-configured (custom-openai, azure-openai) may store a baseUrl. Anything
 * else is rejected — a stored base URL for a fixed-endpoint provider would
 * otherwise redirect the decrypted credential to another host.
 *
 * Returns the normalized URL to store, or null when none was supplied.
 */
function validateKeyBaseUrl(providerId: string, baseUrl: unknown): { ok: true; url: string | null } | { ok: false; error: string } {
  if (baseUrl === undefined || baseUrl === null || String(baseUrl).trim() === "") {
    return { ok: true, url: null };
  }
  if (!acceptsUserBaseUrl(providerId)) {
    return { ok: false, error: baseUrlRejectedMessage(providerId) };
  }
  const validated = validateCustomEndpointUrl(String(baseUrl));
  if (!validated.ok) return { ok: false, error: validated.error! };
  return { ok: true, url: validated.url! };
}

keysRouter.get("/", (req, res) => {
  try {
    const { provider, project, status, search } = req.query;
    let query = db.select().from(apiKeys);
    const conditions: any[] = [];
    if (provider) conditions.push(eq(apiKeys.providerId, provider as string));
    if (project) conditions.push(eq(apiKeys.projectId, project as string));
    if (status) conditions.push(eq(apiKeys.status, status as string));
    if (search) conditions.push(like(apiKeys.friendlyName, `%${search}%`));
    if (conditions.length > 0) query = query.where(and(...conditions)) as any;
    const rows = query.all();
    res.json(rows.map((row: any) => toKeyDto(row)));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

keysRouter.get("/:id", (req, res) => {
  try {
    const row = db.select().from(apiKeys).where(eq(apiKeys.id, req.params.id)).get();
    if (!row) return res.status(404).json({ error: "Key not found" });
    res.json(toKeyDto(row));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

keysRouter.post("/", (req, res) => {
  try {
    const { providerId, friendlyName, projectId, accountLabel, environment, notes, tags } = req.body;
    const key = req.body.apiKey || req.body.rawKey;
    if (!providerId || !key) return res.status(400).json({ error: "providerId and apiKey/rawKey are required" });
    const baseUrlCheck = validateKeyBaseUrl(providerId, req.body.baseUrl);
    if (!baseUrlCheck.ok) return res.status(400).json({ error: baseUrlCheck.error });
    if (providerId === "custom-openai" && !baseUrlCheck.url) {
      return res.status(400).json({ error: "custom-openai requires a base URL: the OpenAI-compatible endpoint this key authenticates against" });
    }
    const id = uuidv4();
    const encryptedKey = encryptApiKey(key);
    const maskedKey = maskApiKey(key);
    const now = new Date().toISOString();
    const newKey = {
      id,
      providerId,
      friendlyName: friendlyName || `${providerId} Key`,
      encryptedKey,
      maskedKey,
      projectId: projectId || null,
      accountLabel: accountLabel || null,
      environment: environment || "production",
      notes: notes || null,
      baseUrl: baseUrlCheck.url,
      status: "not_tested",
      tags: JSON.stringify(tags || []),
      freeModelCount: 0,
      paidModelCount: 0,
      unknownModelCount: 0,
      totalRequests: 0,
      quotaRemaining: null,
      quotaResetAt: null,
      requestsRemaining: null,
      createdAt: now,
      updatedAt: now,
    };
    db.insert(apiKeys).values(newKey).run();
    res.status(201).json(toKeyDto(newKey));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

keysRouter.patch("/:id", (req, res) => {
  try {
    const existing = db.select().from(apiKeys).where(eq(apiKeys.id, req.params.id)).get();
    if (!existing) return res.status(404).json({ error: "Key not found" });
    const { friendlyName, projectId, accountLabel, environment, notes, tags } = req.body;
    const key = req.body.apiKey || req.body.rawKey;
    const updates: any = { updatedAt: new Date().toISOString() };
    if (friendlyName !== undefined) updates.friendlyName = friendlyName;
    if (projectId !== undefined) updates.projectId = projectId;
    if (req.body.baseUrl !== undefined) {
      const baseUrlCheck = validateKeyBaseUrl(existing.providerId, req.body.baseUrl);
      if (!baseUrlCheck.ok) return res.status(400).json({ error: baseUrlCheck.error });
      if (existing.providerId === "custom-openai" && !baseUrlCheck.url) {
        return res.status(400).json({ error: "custom-openai requires a base URL; it cannot be removed" });
      }
      updates.baseUrl = baseUrlCheck.url;
    }
    if (accountLabel !== undefined) updates.accountLabel = accountLabel;
    if (environment !== undefined) updates.environment = environment;
    if (notes !== undefined) updates.notes = notes;
    if (tags !== undefined) updates.tags = JSON.stringify(tags);
    if (key) {
      updates.encryptedKey = encryptApiKey(key);
      updates.maskedKey = maskApiKey(key);
    }
    db.update(apiKeys).set(updates).where(eq(apiKeys.id, req.params.id)).run();
    const updated = db.select().from(apiKeys).where(eq(apiKeys.id, req.params.id)).get();
    res.json(toKeyDto(updated!));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

keysRouter.delete("/:id", (req, res) => {
  try {
    const existing = db.select().from(apiKeys).where(eq(apiKeys.id, req.params.id)).get();
    if (!existing) return res.status(404).json({ error: "Key not found" });
    db.delete(apiKeys).where(eq(apiKeys.id, req.params.id)).run();
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});


keysRouter.post("/:id/test", async (req, res) => {
  try {
    const row = db.select().from(apiKeys).where(eq(apiKeys.id, req.params.id)).get();
    if (!row) return res.status(404).json({ error: "Key not found" });
    const mode = req.body.mode === "full" ? "full" : "lightweight";
    res.json(await testKey(row, mode));
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});

keysRouter.post("/test-all", async (req, res) => {
  try {
    const rows = db.select().from(apiKeys).all();
    const mode = req.body.mode === "full" ? "full" : "lightweight";
    const results: ApiKeyTestResult[] = [];
    for (const row of rows) {
      try {
        results.push(await testKey(row, mode));
      } catch (error) {
        const failed = createEmptyApiKeyTestResult(row.id, row.providerId);
        failed.status = "unknown_error";
        failed.testedAt = new Date().toISOString();
        failed.auth = { ok: false, error: safeErrorMessage(error) };
        failed.errors = [failed.auth.error || "Test failed"];
        results.push(failed);
      }
    }
    res.json(results);
  } catch (err: any) {
    res.status(500).json({ error: safeErrorMessage(err) });
  }
});
