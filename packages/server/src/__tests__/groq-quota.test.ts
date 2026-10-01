import { describe, it, expect } from "vitest";
import { GroqAdapter } from "../providers/groq-adapter.js";

function createAdapterWithHeaders(headers: Record<string, string>): GroqAdapter {
  const adapter = new GroqAdapter({
    baseUrl: "https://api.groq.com/openai/v1",
    apiKey: "test-key",
  });
  // Set protected lastResponseHeaders via type assertion
  (adapter as any).lastResponseHeaders = headers;
  return adapter;
}

describe("GroqAdapter rate-limit header parsing", () => {
  describe("getQuota() with Groq rate-limit headers", () => {
    it("parses x-ratelimit-remaining-requests", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "100",
        "x-ratelimit-limit-requests": "14400",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.requestsRemaining).toBe(100);
      expect(quota!.requestsLimit).toBe(14400);
    });

    it("parses x-ratelimit-remaining-tokens", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-tokens": "50000",
        "x-ratelimit-limit-tokens": "1000000",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.tokensRemaining).toBe(50000);
      expect(quota!.tokensLimit).toBe(1000000);
    });

    it("parses retry-after header", async () => {
      const adapter = createAdapterWithHeaders({
        "retry-after": "30",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.retryAfterSeconds).toBe(30);
    });

    it("parses x-ratelimit-reset-requests header", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "5",
        "x-ratelimit-reset-requests": "60s",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.requestResetAt).not.toBeNull();
      // Reset time should be in the future
      const resetTime = new Date(quota!.requestResetAt!).getTime();
      expect(resetTime).toBeGreaterThan(Date.now());
    });

    it("parses x-ratelimit-reset-tokens header", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-tokens": "100",
        "x-ratelimit-reset-tokens": "30s",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.tokenResetAt).not.toBeNull();
      const resetTime = new Date(quota!.tokenResetAt!).getTime();
      expect(resetTime).toBeGreaterThan(Date.now());
    });

    it("returns null when no rate-limit headers present", async () => {
      const adapter = createAdapterWithHeaders({});
      const quota = await adapter.getQuota();
      expect(quota).toBeNull();
    });

    it("parses all Groq headers together", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "14399",
        "x-ratelimit-limit-requests": "14400",
        "x-ratelimit-remaining-tokens": "999999",
        "x-ratelimit-limit-tokens": "1000000",
        "retry-after": "0",
        "x-ratelimit-reset-requests": "1s",
        "x-ratelimit-reset-tokens": "1s",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.requestsRemaining).toBe(14399);
      expect(quota!.requestsLimit).toBe(14400);
      expect(quota!.tokensRemaining).toBe(999999);
      expect(quota!.tokensLimit).toBe(1000000);
      expect(quota!.retryAfterSeconds).toBe(0);
      expect(quota!.replenishmentMode).toBe("mixed");
    });

    it("returns null for non-numeric rate-limit values", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "abc",
        "x-ratelimit-remaining-tokens": "xyz",
        "retry-after": "not-a-number",
      });
      const quota = await adapter.getQuota();
      // All parsed as null (NaN -> null), but retry-after is also null
      // Since rr === null && tr === null && ra === null, returns null
      expect(quota).toBeNull();
    });

    it("parses mixed headers - only requests available", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "50",
        "x-ratelimit-limit-requests": "100",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.requestsRemaining).toBe(50);
      expect(quota!.tokensRemaining).toBeNull();
      expect(quota!.retryAfterSeconds).toBeNull();
    });

    it("handles reset header without 's' suffix", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "10",
        "x-ratelimit-reset-requests": "120",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      expect(quota!.requestResetAt).not.toBeNull();
    });

    it("returns null for unparseable reset header", async () => {
      const adapter = createAdapterWithHeaders({
        "x-ratelimit-remaining-requests": "10",
        "x-ratelimit-reset-requests": "unknown-format",
      });
      const quota = await adapter.getQuota();
      expect(quota).not.toBeNull();
      // requestResetAt should be null for unparseable format
      expect(quota!.requestResetAt).toBeNull();
    });
  });
});
