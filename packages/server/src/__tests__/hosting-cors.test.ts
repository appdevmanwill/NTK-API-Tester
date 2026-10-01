/**
 * Firebase Hosting bridge tests.
 *
 * Prove the hosted-frontend -> local-backend security contract:
 * 1. The owner's private Firebase Hosting origins are allowlisted for CORS.
 * 2. Chrome Private Network Access preflights get
 *    `Access-Control-Allow-Private-Network: true` ONLY from allowlisted
 *    origins — unapproved origins still get 403 with no CORS permission.
 * 3. The Vite dev/preview origins keep working (regression guard).
 */
import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";

const HOSTING_ORIGINS: string[] = [
  "https://ntk-api-tester.web.app",
  "https://ntk-api-tester.firebaseapp.com",
];

const LOCAL_ORIGINS: string[] = [
  "http://localhost:5173",
  "http://127.0.0.1:4173",
];

describe("Firebase Hosting origin CORS", () => {
  it.each(HOSTING_ORIGINS)(
    "CORS-permits hosted origin %s but rejects an unsigned request (401)",
    async (origin) => {
      const app = createApp();
      const res = await request(app)
        .get("/api/health")
        .set("Origin", origin)
        .expect(401);
      // The CORS permission is granted; the auth middleware is what rejects.
      expect(res.headers["access-control-allow-origin"]).toBe(origin);
    },
  );

  it.each(HOSTING_ORIGINS)(
    "answers Private Network Access preflight from %s",
    async (origin) => {
      const app = createApp();
      const res = await request(app)
        .options("/api/health")
        .set("Origin", origin)
        .set("Access-Control-Request-Method", "GET")
        .set("Access-Control-Request-Private-Network", "true")
        .expect(204);
      expect(res.headers["access-control-allow-private-network"]).toBe("true");
      expect(res.headers["access-control-allow-origin"]).toBe(origin);
    },
  );

  it("never sends the private-network header to unapproved origins", async () => {
    const app = createApp();
    const res = await request(app)
      .options("/api/health")
      .set("Origin", "https://evil.example.com")
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Private-Network", "true");
    expect(res.headers["access-control-allow-private-network"]).toBeUndefined();
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect([403, 404]).toContain(res.status);
  });

  it("rejects GET from an unknown browser origin with 403", async () => {
    const app = createApp();
    const res = await request(app)
      .get("/api/health")
      .set("Origin", "https://evil.example.com");
    expect(res.status).toBe(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it.each(LOCAL_ORIGINS)("keeps Vite dev/preview origin %s working", async (origin) => {
    const app = createApp();
    const res = await request(app)
      .get("/api/health")
      .set("Origin", origin)
      .expect(200);
    expect(res.headers["access-control-allow-origin"]).toBe(origin);
  });

  it("still allows origin-less (non-browser) clients", async () => {
    const app = createApp();
    await request(app).get("/api/health").expect(200);
  });

  it("never allows wildcard origins via NTK_ALLOWED_ORIGINS", async () => {
    const app = createApp({ NTK_ALLOWED_ORIGINS: "*" });
    const res = await request(app)
      .get("/api/health")
      .set("Origin", "https://evil.example.com");
    expect(res.status).toBe(403);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
