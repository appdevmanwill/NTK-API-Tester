/**
 * Standards-based Firebase ID-token verification WITHOUT the Admin SDK.
 *
 * Firebase ID tokens are RS256 JWTs signed by Google's rotating
 * `securetoken@system.gserviceaccount.com` keys, published as a public JWK
 * set. Verification needs no secrets, no service account, and no
 * billing-required service — fully Spark-compatible:
 *
 *   1. fetch/refresh the public JWK set (cached per kid);
 *   2. verify the RS256 signature with Node crypto;
 *   3. enforce issuer (securetoken.google.com/<projectId>), audience
 *      (<projectId>), expiry and subject.
 *
 * The JWKS source and clock are injectable so tests can sign tokens with
 * their own keys instead of Google's.
 */
import { createPublicKey, createVerify, type KeyObject } from "node:crypto";

export const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export interface JsonWebKeyLike {
  kid?: string;
  kty?: string;
  alg?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

export interface FirebaseTokenVerifierDeps {
  /** Returns the current public JWK set keyed by kid. */
  fetchJwks(): Promise<Map<string, JsonWebKeyLike>>;
  /** Wall clock in seconds (injectable for tests). */
  now(): number;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string | null;
}

export class FirebaseTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FirebaseTokenError";
  }
}

interface JwksCache {
  keys: Map<string, JsonWebKeyLike>;
  fetchedAt: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // refresh hourly; unknown kid forces a refetch

function base64UrlDecode(segment: string): Buffer {
  return Buffer.from(segment.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

async function fetchGoogleJwks(): Promise<Map<string, JsonWebKeyLike>> {
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) throw new FirebaseTokenError(`JWKS fetch failed: HTTP ${res.status}`);
  const body = (await res.json()) as { keys?: JsonWebKeyLike[] };
  const map = new Map<string, JsonWebKeyLike>();
  for (const key of body.keys ?? []) {
    if (typeof key.kid === "string") map.set(key.kid, key);
  }
  return map;
}

export interface FirebaseTokenVerifier {
  verify(token: string): Promise<VerifiedFirebaseToken>;
}

export function createFirebaseTokenVerifier(
  projectId: string,
  deps: Partial<FirebaseTokenVerifierDeps> = {},
): FirebaseTokenVerifier {
  const clock = deps.now ?? (() => Math.floor(Date.now() / 1000));
  let cache: JwksCache | null = null;

  async function loadKeys(force: boolean): Promise<Map<string, JsonWebKeyLike>> {
    const fetcher = deps.fetchJwks ?? fetchGoogleJwks;
    if (!force && cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.keys;
    const keys = await fetcher();
    cache = { keys, fetchedAt: Date.now() };
    return keys;
  }

  function verifySignature(signingInput: string, signature: Buffer, jwk: JsonWebKeyLike): boolean {
    if (jwk.kty !== "RSA") return false;
    let publicKey: KeyObject;
    try {
      publicKey = createPublicKey({ key: jwk as JsonWebKey, format: "jwk" });
    } catch {
      return false;
    }
    return createVerify("RSA-SHA256").update(signingInput).verify(publicKey, signature);
  }

  return {
    async verify(token: string): Promise<VerifiedFirebaseToken> {
      const parts = token.split(".");
      if (parts.length !== 3) throw new FirebaseTokenError("Malformed token");
      const [headerSegment, payloadSegment, signatureSegment] = parts;

      let header: { alg?: string; kid?: string };
      let payload: Record<string, unknown>;
      try {
        header = JSON.parse(base64UrlDecode(headerSegment).toString("utf8")) as typeof header;
        payload = JSON.parse(base64UrlDecode(payloadSegment).toString("utf8")) as typeof payload;
      } catch {
        throw new FirebaseTokenError("Malformed token");
      }

      if (header.alg !== "RS256" || typeof header.kid !== "string") {
        throw new FirebaseTokenError("Unsupported token algorithm");
      }

      let keys = await loadKeys(false);
      let jwk = keys.get(header.kid);
      if (!jwk) {
        keys = await loadKeys(true);
        jwk = keys.get(header.kid);
      }
      if (!jwk) throw new FirebaseTokenError("Unknown signing key");

      const signature = base64UrlDecode(signatureSegment);
      if (!verifySignature(`${headerSegment}.${payloadSegment}`, signature, jwk)) {
        throw new FirebaseTokenError("Invalid signature");
      }

      const now = clock();
      const validIssuers = [
        `https://securetoken.google.com/${projectId}`,
        `https://identitytoolkit.google.com/${projectId}`,
      ];
      if (typeof payload.iss !== "string" || !validIssuers.includes(payload.iss)) {
        throw new FirebaseTokenError("Invalid issuer");
      }
      if (payload.aud !== projectId) throw new FirebaseTokenError("Invalid audience");
      if (typeof payload.exp !== "number" || payload.exp <= now) {
        throw new FirebaseTokenError("Token expired");
      }
      if (typeof payload.iat !== "number" || payload.iat > now + 300) {
        throw new FirebaseTokenError("Invalid issued-at");
      }
      if (typeof payload.sub !== "string" || payload.sub.length === 0) {
        throw new FirebaseTokenError("Invalid subject");
      }

      return {
        uid: payload.sub,
        email: typeof payload.email === "string" ? payload.email : null,
      };
    },
  };
}
