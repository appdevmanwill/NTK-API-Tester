/**
 * Firebase ID-token enforcement tests.
 *
 * Signs real RS256 JWTs with a locally generated key pair and injects the
 * public JWK set, so signature/issuer/audience/expiry verification is
 * exercised with genuine cryptography — no network, no real credentials.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { generateKeyPairSync, sign as cryptoSign, type KeyObject } from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import {
  createFirebaseTokenVerifier,
  type JsonWebKeyLike,
} from "../services/firebase-token-verifier.js";

const PROJECT_ID = "ntk-api-tester";
const HOSTED_ORIGIN = "https://ntk-api-tester.web.app";
const DEV_ORIGIN = "http://localhost:5173";

let privateKey: KeyObject;
let publicJwk: JsonWebKeyLike;
let kid: string;

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function makeToken(overrides: Record<string, unknown> = {}, headerOverrides: Record<string, unknown> = {}): string {
  const header = { alg: "RS256", kid, ...headerOverrides };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: "user-123",
    iat: now - 10,
    exp: now + 3500,
    email: "owner@example.com",
    ...overrides,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = cryptoSign("RSA-SHA256", Buffer.from(signingInput), privateKey);
  return `${signingInput}.${b64url(signature)}`;
}

beforeAll(() => {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  privateKey = pair.privateKey;
  const jwk = pair.publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  kid = "test-key-1";
  publicJwk = { ...jwk, kid, kty: "RSA", alg: "RS256" } as JsonWebKeyLike;
});

function testVerifier() {
  return createFirebaseTokenVerifier(PROJECT_ID, {
    fetchJwks: async () => new Map([[kid, publicJwk]]),
    now: () => Math.floor(Date.now() / 1000),
  });
}

function appWithAuth(env: NodeJS.ProcessEnv = {}) {
  return createApp(env, { firebaseVerifier: testVerifier() });
}

describe("hosted-origin requests require a valid Firebase ID token", () => {
  it("rejects a hosted-origin request without Authorization (401)", async () => {
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN);
    expect(res.status).toBe(401);
  });

  it("rejects a garbage Bearer token (401)", async () => {
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", "Bearer not-a-jwt");
    expect(res.status).toBe(401);
  });

  it("rejects a token signed by an unknown key (401)", async () => {
    const { privateKey: otherPrivate } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const header = b64url(JSON.stringify({ alg: "RS256", kid: "unknown-kid" }));
    const now = Math.floor(Date.now() / 1000);
    const payload = b64url(JSON.stringify({
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      aud: PROJECT_ID, sub: "x", iat: now, exp: now + 1000,
    }));
    const signature = b64url(cryptoSign("RSA-SHA256", Buffer.from(`${header}.${payload}`), otherPrivate));
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${header}.${payload}.${signature}`);
    expect(res.status).toBe(401);
  });

  it.each([
    ["wrong issuer", { iss: "https://securetoken.google.com/other-project" }],
    ["wrong audience", { aud: "other-project" }],
    ["expired", { exp: Math.floor(Date.now() / 1000) - 100 }],
    ["future issued-at", { iat: Math.floor(Date.now() / 1000) + 4000 }],
    ["empty subject", { sub: "" }],
  ])("rejects token with %s (401)", async (_label, overrides) => {
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken(overrides)}`);
    expect(res.status).toBe(401);
  });

  it("accepts a valid token from a hosted origin", async () => {
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("accepts the identitytoolkit issuer variant", async () => {
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken({ iss: `https://identitytoolkit.google.com/${PROJECT_ID}` })}`);
    expect(res.status).toBe(200);
  });

  it("still answers preflights without a token (CORS OPTIONS)", async () => {
    const res = await request(appWithAuth())
      .options("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Access-Control-Request-Method", "GET");
    expect(res.status).toBeLessThan(400);
  });
});

describe("local traffic keeps the existing trust model", () => {
  it("dev-origin request needs no token", async () => {
    const res = await request(appWithAuth())
      .get("/api/health")
      .set("Origin", DEV_ORIGIN);
    expect(res.status).toBe(200);
  });

  it("origin-less (non-browser) request needs no token", async () => {
    const res = await request(appWithAuth()).get("/api/health");
    expect(res.status).toBe(200);
  });

  it("NTK_REQUIRE_FIREBASE_AUTH=true enforces tokens even without an Origin", async () => {
    const app = appWithAuth({ NTK_REQUIRE_FIREBASE_AUTH: "true" });
    const noToken = await request(app).get("/api/health");
    expect(noToken.status).toBe(401);
    const withToken = await request(app)
      .get("/api/health")
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(withToken.status).toBe(200);
  });
});
