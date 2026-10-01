/**
 * Credential endpoint policy.
 *
 * Decides which base URL a decrypted API key may be sent to. The invariant:
 * for a provider with a VERIFIED fixed production endpoint, the credential is
 * only ever sent to that canonical endpoint — a baseUrl stored on (or
 * submitted with) an API key record can never redirect it elsewhere.
 */

import { getProviderById } from "@ntk/shared";

/**
 * Providers whose production endpoint is verified and fixed. Any baseUrl
 * override stored on a key for one of these providers is ignored; the
 * canonical registered endpoint is always used.
 */
export const FIXED_ENDPOINT_PROVIDERS: ReadonlySet<string> = new Set([
  "openai",
  "google-gemini",
  "anthropic",
  "openrouter",
  "groq",
  "opencode-zen",
]);

/**
 * Providers that legitimately require a user-supplied base URL, because their
 * endpoint is per-account / per-deployment and cannot be registered canonically.
 * These are the ONLY providers for which a stored baseUrl is honored.
 */
export const USER_ENDPOINT_PROVIDERS: ReadonlySet<string> = new Set([
  "custom-openai",
  "azure-openai",
]);

/**
 * Developer escape hatch. When explicitly enabled, baseUrl overrides for
 * fixed-endpoint providers are honored — the credential will then be sent to
 * the overridden endpoint. Disabled by default; intended only for local
 * protocol development against a mock server.
 */
export function baseUrlOverrideEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.NTK_ALLOW_BASEURL_OVERRIDE;
  return flag === "1" || flag === "true";
}

export function isFixedEndpointProvider(providerId: string): boolean {
  return FIXED_ENDPOINT_PROVIDERS.has(providerId);
}

/** True when this provider accepts (or requires) a user-supplied base URL. */
export function acceptsUserBaseUrl(providerId: string): boolean {
  return USER_ENDPOINT_PROVIDERS.has(providerId);
}

export interface ValidatedEndpointUrl {
  ok: boolean;
  /** Normalized absolute URL string (trim applied). Present only when ok. */
  url?: string;
  error?: string;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Validate a user-supplied custom endpoint base URL.
 *
 * Rules:
 * - must be an absolute http(s) URL;
 * - remote hosts MUST use https;
 * - http is permitted only for explicit loopback development endpoints
 *   (localhost / 127.0.0.1 / [::1]);
 * - every other scheme (javascript:, file:, data:, ftp:, ws:, ...) is rejected.
 */
export function validateCustomEndpointUrl(raw: string): ValidatedEndpointUrl {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "Base URL is required" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Base URL is not a valid absolute URL (include the scheme, e.g. https://)" };
  }

  if (parsed.protocol === "https:") {
    return { ok: true, url: parsed.toString() };
  }

  if (parsed.protocol === "http:") {
    if (isLoopbackHost(parsed.hostname)) {
      return { ok: true, url: parsed.toString() };
    }
    return {
      ok: false,
      error: "HTTP is only allowed for localhost/127.0.0.1 development endpoints; remote endpoints must use https://",
    };
  }

  return {
    ok: false,
    error: `URL scheme "${parsed.protocol.replace(":", "")}" is not allowed. Use https:// (or http:// only for localhost development).`,
  };
}

/**
 * Resolve the base URL a provider adapter must use.
 *
 * - custom-openai / azure-openai: the stored/submitted baseUrl is REQUIRED
 *   (custom-openai) or optional (azure-openai) and must pass URL validation.
 * - fixed-endpoint providers: always the canonical endpoint; an override is
 *   ignored unless the developer flag explicitly enables it (with a warning).
 * - everything else: the provider's canonical registered endpoint; overrides
 *   are ignored for the same credential-redirection reason.
 */
export function resolveProviderBaseUrl(
  providerId: string,
  requestedBaseUrl: string | undefined,
  canonicalBaseUrl: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): { baseUrl: string; ignoredOverride: boolean } {
  if (acceptsUserBaseUrl(providerId)) {
    if (requestedBaseUrl && requestedBaseUrl.trim()) {
      const validated = validateCustomEndpointUrl(requestedBaseUrl);
      if (!validated.ok) {
        throw new Error(`Provider ${providerId} base URL rejected: ${validated.error}`);
      }
      return { baseUrl: validated.url!, ignoredOverride: false };
    }
    if (providerId === "custom-openai") {
      throw new Error(
        "Provider custom-openai requires a base URL: enter the OpenAI-compatible endpoint this key should authenticate against",
      );
    }
    // azure-openai without a base URL: caller decides whether that is fatal.
    if (canonicalBaseUrl) return { baseUrl: canonicalBaseUrl, ignoredOverride: false };
    throw new Error(
      "Provider azure-openai requires your deployment base URL (e.g. https://<resource>.openai.azure.com/openai/v1)",
    );
  }

  if (requestedBaseUrl && requestedBaseUrl.trim() && !baseUrlOverrideEnabled(env)) {
    // Security-critical ignore: never redirect a fixed-provider credential.
    return { baseUrl: canonicalBaseUrl!, ignoredOverride: true };
  }

  const effective = (baseUrlOverrideEnabled(env) && requestedBaseUrl?.trim() ? requestedBaseUrl : canonicalBaseUrl)!;
  if (baseUrlOverrideEnabled(env) && requestedBaseUrl?.trim()) {
    console.warn(
      `[NTK] NTK_ALLOW_BASEURL_OVERRIDE is enabled: the ${providerId} credential WILL be sent to ${effective} instead of ${canonicalBaseUrl}`,
    );
  }
  return { baseUrl: effective, ignoredOverride: false };
}

/** Human-readable reason a stored baseUrl cannot be saved for a provider. */
export function baseUrlRejectedMessage(providerId: string): string {
  const provider = getProviderById(providerId);
  const name = provider?.name ?? providerId;
  if (isFixedEndpointProvider(providerId)) {
    return `${name} uses its verified fixed endpoint (${provider?.defaultBaseUrl ?? "registered endpoint"}); a custom base URL would redirect your API key elsewhere and is not accepted`;
  }
  return `${name} uses its registered endpoint and does not accept a custom base URL`;
}
