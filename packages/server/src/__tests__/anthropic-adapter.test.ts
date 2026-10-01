import { describe, it, expect } from "vitest";
import { AnthropicAdapter } from "../providers/anthropic-adapter.js";

function createAdapter(): AnthropicAdapter {
  return new AnthropicAdapter("test-api-key", "https://api.anthropic.com");
}

describe("AnthropicAdapter.normalizeError()", () => {
  const adapter = createAdapter();

  describe("authentication errors", () => {
    it("classifies 401 as auth_failed", () => {
      const result = adapter.normalizeError(new Error("HTTP 401: Unauthorized"));
      expect(result.code).toBe("auth_failed");
      expect(result.retryable).toBe(false);
      expect(result.httpStatus).toBeUndefined();
    });

    it("classifies 403 as auth_failed", () => {
      const result = adapter.normalizeError(new Error("HTTP 403: Forbidden"));
      expect(result.code).toBe("auth_failed");
      expect(result.retryable).toBe(false);
    });

    it("classifies error message containing 401 as auth_failed", () => {
      const result = adapter.normalizeError("Request failed with status 401");
      expect(result.code).toBe("auth_failed");
      expect(result.retryable).toBe(false);
    });

    it("classifies error message containing 403 as auth_failed", () => {
      const result = adapter.normalizeError("Access denied 403 response");
      expect(result.code).toBe("auth_failed");
      expect(result.retryable).toBe(false);
    });
  });

  describe("rate limit errors", () => {
    it("classifies 429 as rate_limited", () => {
      const result = adapter.normalizeError(new Error("HTTP 429: Too Many Requests"));
      expect(result.code).toBe("rate_limited");
      expect(result.retryable).toBe(true);
      expect(result.httpStatus).toBe(429);
    });

    it("classifies error message containing 429 as rate_limited", () => {
      const result = adapter.normalizeError("Rate limit exceeded (429)");
      expect(result.code).toBe("rate_limited");
      expect(result.retryable).toBe(true);
    });
  });

  describe("provider down errors", () => {
    it("classifies 529 as provider_down", () => {
      const result = adapter.normalizeError(new Error("HTTP 529: Service Overloaded"));
      expect(result.code).toBe("provider_down");
      expect(result.retryable).toBe(true);
      expect(result.httpStatus).toBe(529);
    });

    it("classifies error message containing 529 as provider_down", () => {
      const result = adapter.normalizeError("Overloaded error 529");
      expect(result.code).toBe("provider_down");
      expect(result.retryable).toBe(true);
    });
  });

  describe("unknown errors", () => {
    it("classifies generic error as unknown", () => {
      const result = adapter.normalizeError(new Error("Something went wrong"));
      expect(result.code).toBe("unknown");
      expect(result.retryable).toBe(false);
    });

    it("classifies non-Error values as unknown", () => {
      const result = adapter.normalizeError("string error");
      expect(result.code).toBe("unknown");
      expect(result.retryable).toBe(false);
    });

    it("classifies number errors as unknown", () => {
      const result = adapter.normalizeError(42);
      expect(result.code).toBe("unknown");
      expect(result.retryable).toBe(false);
    });

    it("classifies null as unknown", () => {
      const result = adapter.normalizeError(null);
      expect(result.code).toBe("unknown");
      expect(result.retryable).toBe(false);
    });
  });

  describe("error message preservation", () => {
    it("preserves original error message", () => {
      const msg = "HTTP 429: Rate limited by provider";
      const result = adapter.normalizeError(new Error(msg));
      expect(result.message).toBe(msg);
    });

    it("preserves string error message", () => {
      const msg = "Connection timeout after 30s";
      const result = adapter.normalizeError(msg);
      expect(result.message).toBe(msg);
    });
  });

  describe("AnthropicAdapter providerId", () => {
    it("has correct providerId", () => {
      expect(adapter.providerId).toBe("anthropic");
    });
  });
});
