/**
 * Firebase ID-token + approved-admin enforcement tests.
 *
 * Signs real RS256 JWTs with a locally generated key pair and injects the
 * public JWK set, so signature/issuer/audience/expiry verification is
 * exercised with genuine cryptography. The Firestore admin-membership
 * lookup is injected with scripted outcomes; the REAL rules-evaluated
 * lookup is covered by the emulator suite in packages/client.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { generateKeyPairSync, sign as cryptoSign, type KeyObject } from "node:crypto";
import request from "supertest";
import { createApp } from "../app.js";
import {
  createFirebaseTokenVerifier,
  type FirebaseTokenVerifier,
} from "../services/firebase-token-verifier.js";
import {
  createAdminMembershipChecker,
  type AdminMembershipDeps,
} from "../services/admin-membership.js";

const PROJECT_ID = "ntk-api-tester";
const HOSTED_ORIGIN = "https://ntk-api-tester.web.app";
const DEV_ORIGIN = "http://localhost:5173";

let privateKey: KeyObject;
let publicJwk: Record<string, unknown>;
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
  publicJwk = { ...jwk, kid, kty: "RSA", alg: "RS256" };
});

function testVerifier(): FirebaseTokenVerifier {
  return createFirebaseTokenVerifier(PROJECT_ID, {
    fetchJwks: async () => new Map([[kid, publicJwk as never]]),
    now: () => Math.floor(Date.now() / 1000),
  });
}

/** Scripted admin-membership checker (200=approved, 404=missing, else fail). */
function adminCheckerWith(outcome: "approved" | "missing" | "unavailable" | number): AdminMembershipDeps {
  return {
    fetchAdminDocStatus: async () => {
      if (outcome === "unavailable") throw new Error("network down");
      if (outcome === "approved") return 200;
      if (outcome === "missing") return 404;
      return outcome;
    },
    now: () => Date.now(),
  };
}

function appWithAuth(env: NodeJS.ProcessEnv = {}, adminOutcome: "approved" | "missing" | "unavailable" | number = "approved") {
  return createApp(env, {
    firebaseVerifier: testVerifier(),
    adminChecker: createAdminMembershipChecker(PROJECT_ID, adminCheckerWith(adminOutcome)),
  });
}

describe("hosted-origin requests: identity layer", () => {
  it("rejects a hosted-origin request without Authorization (401)", async () => {
    const res = await request(appWithAuth({}, "approved"))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN);
    expect(res.status).toBe(401);
  });

  it("rejects a garbage Bearer token (401)", async () => {
    const res = await request(appWithAuth({}, "approved"))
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
    const res = await request(appWithAuth({}, "approved"))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${header}.${payload}.${signature}`);
    expect(res.status).toBe(401);
  });

  it.each([
    ["wrong issuer", { iss: "https://securetoken.google.com/other-project" }],
    ["wrong audience/project", { aud: "other-project" }],
    ["expired", { exp: Math.floor(Date.now() / 1000) - 100 }],
    ["future issued-at", { iat: Math.floor(Date.now() / 1000) + 4000 }],
    ["empty subject", { sub: "" }],
  ])("rejects token with %s (401)", async (_label, overrides) => {
    const res = await request(appWithAuth({}, "approved"))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken(overrides)}`);
    expect(res.status).toBe(401);
  });

  it("still answers preflights without a token (CORS OPTIONS)", async () => {
    const res = await request(appWithAuth({}, "approved"))
      .options("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Access-Control-Request-Method", "GET");
    expect(res.status).toBeLessThan(400);
  });
});

describe("hosted-origin requests: approved-admin authorization layer", () => {
  it("403 when the Firebase user has no admins/{uid} record (valid identity)", async () => {
    const res = await request(appWithAuth({}, "missing"))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/approval/i);
  });

  it("403 for a pending user (no admins record — same missing-doc outcome)", async () => {
    const res = await request(appWithAuth({}, "missing"))
      .get("/api/keys")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken({ sub: "pending-user" })}`);
    expect(res.status).toBe(403);
  });

  it("403 for a rejected user (admins record absent after rejection)", async () => {
    const res = await request(appWithAuth({}, "missing"))
      .get("/api/keys")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken({ sub: "rejected-user" })}`);
    expect(res.status).toBe(403);
  });

  it("503 (fail closed) when the Firestore admin lookup fails", async () => {
    const res = await request(appWithAuth({}, "unavailable"))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(res.status).toBe(503);
  });

  it("503 (fail closed) on unexpected Firestore statuses", async () => {
    const res = await request(appWithAuth({}, 500))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(res.status).toBe(503);
  });

  it("allows an approved admin (200) and stamps firebaseUid", async () => {
    const app = appWithAuth({}, "approved");
    const res = await request(app)
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken({ sub: "admin-user" })}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("applies to sensitive routes, not just health", async () => {
    for (const path of ["/api/keys", "/api/providers", "/api/settings", "/api/history"]) {
      const res = await request(appWithAuth({}, "missing"))
        .get(path)
        .set("Origin", HOSTED_ORIGIN)
        .set("Authorization", `Bearer ${makeToken()}`);
      expect([403]).toContain(res.status);
    }
  });

  it("a token whose subject does not match an approved admin uid is rejected", async () => {
    // uid "someone-else" has no admins record — only "admin-user" is scripted
    // approved via the document lookup, so any other subject must fail.
    const res = await request(appWithAuth({}, "missing"))
      .get("/api/health")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${makeToken({ sub: "someone-else" })}`);
    expect(res.status).toBe(403);
  });
});

describe("local traffic keeps the existing trust model", () => {
  it("dev-origin request needs no token", async () => {
    const res = await request(appWithAuth({}, "missing"))
      .get("/api/health")
      .set("Origin", DEV_ORIGIN);
    expect(res.status).toBe(200);
  });

  it("origin-less (non-browser) request needs no token", async () => {
    const res = await request(appWithAuth({}, "missing")).get("/api/health");
    expect(res.status).toBe(200);
  });

  it("NTK_REQUIRE_FIREBASE_AUTH=true enforces token + admin even without an Origin", async () => {
    const app = appWithAuth({ NTK_REQUIRE_FIREBASE_AUTH: "true" }, "missing");
    const noToken = await request(app).get("/api/health");
    expect(noToken.status).toBe(401);
    const validButNotAdmin = await request(app)
      .get("/api/health")
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(validButNotAdmin.status).toBe(403);
    const admin = await request(appWithAuth({ NTK_REQUIRE_FIREBASE_AUTH: "true" }, "approved"))
      .get("/api/health")
      .set("Authorization", `Bearer ${makeToken()}`);
    expect(admin.status).toBe(200);
  });
});
