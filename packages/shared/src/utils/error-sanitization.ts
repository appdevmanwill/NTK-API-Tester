/**
 * Provider error sanitization.
 *
 * Raw provider response bodies must never be exposed or persisted verbatim:
 * they can echo back API keys, authorization headers, or oversized debug
 * payloads. These helpers reduce a raw body to a short, redacted detail string
 * suitable for inclusion in an error message.
 */

const MAX_DETAIL_LENGTH = 200;

/** Patterns that look like credentials or secrets. */
const SECRET_PATTERNS: RegExp[] = [
  /\bAIza[A-Za-z0-9_-]{35}\b/g,
  /\bhf_[A-Za-z0-9]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bk-[A-Za-z0-9_-]{20,}\b/g,
  /\bgsk_[A-Za-z0-9]+/g,
  /\bghp_[A-Za-z0-9]+/g,
  /\bxai-[A-Za-z0-9]+/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bAuthorization[":\s]+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bapi[_-]?key[":\s=]+["']?[A-Za-z0-9._~+/=-]{8,}/gi,
  /\beyJ[A-Za-z0-9._-]{10,}\b/g, // JWTs
  /\b[a-f0-9]{32,}\b/gi, // long hex blobs
  /\b[A-Za-z0-9+/]{40,}={0,2}\b/g, // long base64 blobs
];

function redactSecrets(text: string): string {
  let out = text;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  return out;
}

/**
 * Extract a short, safe detail string from a raw provider response body.
 * Prefers provider error structures (`error.message`, `error.code`, `message`)
 * and falls back to the first non-empty line of the body. Always redacts
 * secret-looking substrings and truncates.
 */
export function sanitizeProviderErrorDetail(rawBody: string | null | undefined): string {
  if (rawBody === null || rawBody === undefined) return "";

  let candidate = "";

  try {
    const parsed = JSON.parse(rawBody);
    if (parsed && typeof parsed === "object") {
      const err = (parsed as Record<string, unknown>).error;
      if (err && typeof err === "object") {
        const e = err as Record<string, unknown>;
        const parts = [e.code, e.type, e.message]
          .filter((v): v is string => typeof v === "string" && v.length > 0);
        candidate = parts.join(" ");
      } else if (typeof err === "string") {
        candidate = err;
      } else {
        const msg = (parsed as Record<string, unknown>).message;
        if (typeof msg === "string") candidate = msg;
      }
    } else if (typeof parsed === "string") {
      candidate = parsed;
    }
  } catch {
    candidate = rawBody;
  }

  if (!candidate) candidate = String(rawBody);

  // Collapse to the first non-empty line to avoid persisting huge payloads,
  // then redact secrets and truncate to a bounded length.
  const firstLine = candidate.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? candidate;
  return redactSecrets(firstLine).slice(0, MAX_DETAIL_LENGTH);
}

/**
 * Build a safe HTTP error message from a provider response status and body.
 * Replaces patterns like `HTTP 401: <full raw body>` with a bounded, redacted
 * detail: `HTTP 401 (Unauthorized): <short sanitized detail>`.
 */
export function providerHttpErrorMessage(status: number, rawBody: string | null | undefined): string {
  const reasonMap: Record<number, string> = {
    400: "Bad Request",
    401: "Unauthorized",
    402: "Payment Required",
    403: "Forbidden",
    404: "Not Found",
    408: "Request Timeout",
    413: "Payload Too Large",
    422: "Unprocessable Entity",
    429: "Too Many Requests",
    500: "Internal Server Error",
    502: "Bad Gateway",
    503: "Service Unavailable",
    504: "Gateway Timeout",
    529: "Service Overloaded",
  };
  const reason = reasonMap[status];
  const detail = sanitizeProviderErrorDetail(rawBody);
  const base = reason ? `HTTP ${status} (${reason})` : `HTTP ${status}`;
  return detail ? `${base}: ${detail}` : base;
}
