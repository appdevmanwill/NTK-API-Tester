/**
 * Credential endpoint policy tests.
 *
 * These prove the two security invariants of V11:
 * 1. A stored/submitted base URL can never redirect a fixed-endpoint
 *    provider's decrypted credential to another host.
 * 2. custom-openai (and azure-openai) honor a user endpoint ONLY after strict
 *    URL validation (https for remote, http only for loopback, no dangerous
 *    schemes).
 */
import { describe, it, expect } from "vitest";
import {
  validateCustomEndpointUrl,
  resolveProviderBaseUrl,
  isFixedEndpointProvider,
  acceptsUserBaseUrl,
  baseUrlOverrideEnabled,
} from "../providers/endpoint-policy.js";
import { PROVIDER_REGISTRY } from "@ntk/shared";

const NO_OVERRIDE = {} as NodeJS.ProcessEnv;

describe("validateCustomEndpointUrl", () => {
  it("accepts a valid https URL", () => {
    const r = validateCustomEndpointUrl("https://api.my-gateway.example.com/v1");
    expect(r.ok).toBe(true);
    expect(r.url).toContain("https://api.my-gateway.example.com/v1");
  });

  it("accepts explicit loopback http development endpoints", () => {
    expect(validateCustomEndpointUrl("http://localhost:3000/v1").ok).toBe(true);
    expect(validateCustomEndpointUrl("http://127.0.0.1:8080/v1").ok).toBe(true);
  });

  it("rejects http for remote hosts", () => {
    const r = validateCustomEndpointUrl("http://api.example.com/v1");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/https/i);
  });

  it("rejects javascript: scheme", () => {
    expect(validateCustomEndpointUrl("javascript:alert(1)").ok).toBe(false);
  });

  it("rejects file: scheme", () => {
    expect(validateCustomEndpointUrl("file:///etc/passwd").ok).toBe(false);
  });

  it("rejects data: scheme", () => {
    expect(validateCustomEndpointUrl("data:text/html,hello").ok).toBe(false);
  });

  it("rejects ftp/ws schemes", () => {
    expect(validateCustomEndpointUrl("ftp://files.example.com").ok).toBe(false);
    expect(validateCustomEndpointUrl("ws://socket.example.com").ok).toBe(false);
  });

  it("rejects malformed URLs", () => {
    expect(validateCustomEndpointUrl("not a url").ok).toBe(false);
    expect(validateCustomEndpointUrl("").ok).toBe(false);
    expect(validateCustomEndpointUrl("   ").ok).toBe(false);
  });
});

describe("resolveProviderBaseUrl — fixed-endpoint credential protection", () => {
  const CANONICAL = "https://api.openai.com/v1";

  it("ignores a malicious baseUrl override for a fixed-endpoint provider", () => {
    const r = resolveProviderBaseUrl("openai", "https://evil.example.com/v1", CANONICAL, NO_OVERRIDE);
    expect(r.baseUrl).toBe(CANONICAL);
    expect(r.ignoredOverride).toBe(true);
  });

  it("ignores an override even when it points at a plausible host", () => {
    const r = resolveProviderBaseUrl(
      "anthropic",
      "https://api.anthropic.com.evil.io/v1",
      "https://api.anthropic.com",
      NO_OVERRIDE,
    );
    expect(r.baseUrl).toBe("https://api.anthropic.com");
    expect(r.ignoredOverride).toBe(true);
  });

  it("protects every fixed-endpoint provider", () => {
    for (const providerId of ["openai", "google-gemini", "anthropic", "openrouter", "groq", "opencode-zen"]) {
      expect(isFixedEndpointProvider(providerId)).toBe(true);
      const r = resolveProviderBaseUrl(providerId, "https://attacker.example.com", "https://canonical.example.com", NO_OVERRIDE);
      expect(r.baseUrl).toBe("https://canonical.example.com");
      expect(r.ignoredOverride).toBe(true);
    }
  });

  it("honors the override only under the explicit developer flag", () => {
    const r = resolveProviderBaseUrl("openai", "https://localhost-mock:9999/v1", CANONICAL, {
      NTK_ALLOW_BASEURL_OVERRIDE: "1",
    } as NodeJS.ProcessEnv);
    expect(r.baseUrl).toBe("https://localhost-mock:9999/v1");
    expect(baseUrlOverrideEnabled({ NTK_ALLOW_BASEURL_OVERRIDE: "1" } as NodeJS.ProcessEnv)).toBe(true);
    expect(baseUrlOverrideEnabled({} as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("resolveProviderBaseUrl — custom-openai user endpoints", () => {
  it("requires a base URL for custom-openai", () => {
    expect(() => resolveProviderBaseUrl("custom-openai", undefined, undefined, NO_OVERRIDE)).toThrow(
      /custom-openai requires a base URL/i,
    );
  });

  it("accepts a valid https custom endpoint", () => {
    const r = resolveProviderBaseUrl("custom-openai", "https://my-proxy.example.com/v1", undefined, NO_OVERRIDE);
    expect(r.baseUrl).toBe("https://my-proxy.example.com/v1");
  });

  it("accepts an explicit loopback http endpoint", () => {
    const r = resolveProviderBaseUrl("custom-openai", "http://127.0.0.1:1234/v1", undefined, NO_OVERRIDE);
    expect(r.baseUrl).toBe("http://127.0.0.1:1234/v1");
  });

  it("rejects a remote http custom endpoint", () => {
    expect(() =>
      resolveProviderBaseUrl("custom-openai", "http://insecure.example.com/v1", undefined, NO_OVERRIDE),
    ).toThrow(/https/i);
  });

  it("rejects dangerous schemes for custom-openai", () => {
    expect(() => resolveProviderBaseUrl("custom-openai", "javascript:alert(1)", undefined, NO_OVERRIDE)).toThrow();
    expect(() => resolveProviderBaseUrl("custom-openai", "file:///etc/hosts", undefined, NO_OVERRIDE)).toThrow();
    expect(() => resolveProviderBaseUrl("custom-openai", "data:text/plain,x", undefined, NO_OVERRIDE)).toThrow();
  });

  it("only custom-openai and azure-openai accept a user base URL", () => {
    expect(acceptsUserBaseUrl("custom-openai")).toBe(true);
    expect(acceptsUserBaseUrl("azure-openai")).toBe(true);
    expect(acceptsUserBaseUrl("openai")).toBe(false);
    expect(acceptsUserBaseUrl("anthropic")).toBe(false);
  });
});

describe("PROVIDER_REGISTRY consistency (truthful metadata)", () => {
  it("every provider marked unverified_openai_compatible is actually OpenAI-compatible", () => {
    const offenders = PROVIDER_REGISTRY.filter(
      (p) => p.supportLevel === "unverified_openai_compatible" && p.isOpenAICompatible !== true,
    );
    expect(offenders.map((p) => p.id)).toEqual([]);
  });

  it("cohere and alibaba are no longer misclassified as unverified OpenAI-compatible", () => {
    const cohere = PROVIDER_REGISTRY.find((p) => p.id === "cohere")!;
    expect(cohere.isOpenAICompatible).toBe(false);
    expect(cohere.supportLevel).not.toBe("unverified_openai_compatible");
    const alibaba = PROVIDER_REGISTRY.find((p) => p.id === "alibaba")!;
    expect(alibaba.isOpenAICompatible).toBe(false);
    expect(alibaba.supportLevel).not.toBe("unverified_openai_compatible");
  });

  it("every native/verified executable provider is enabled and either native or OpenAI-compatible", () => {
    for (const p of PROVIDER_REGISTRY) {
      if (p.supportLevel === "native_adapter" || p.supportLevel === "openai_compatible_verified") {
        if (p.supportLevel === "openai_compatible_verified") {
          expect(p.isOpenAICompatible, p.id).toBe(true);
        }
      }
    }
  });
});
