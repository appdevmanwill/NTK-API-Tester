/**
 * Hosted/local API-base resolution tests.
 *
 * Regression guard: the hosted base MUST include the `/api` prefix — the
 * Express routes mount under /api, so a base without it produced 404s for
 * every hosted-origin API call (found during live deployment testing).
 */
import { describe, it, expect } from "vitest";
import { isHostedDeployment, LOCAL_API_ROOT, resolveApiBase } from "../lib/runtime";

describe("isHostedDeployment", () => {
  it("recognizes Firebase Hosting domains", () => {
    expect(isHostedDeployment("ntk-api-tester.web.app")).toBe(true);
    expect(isHostedDeployment("ntk-api-tester.firebaseapp.com")).toBe(true);
  });

  it("rejects local and unrelated hosts", () => {
    expect(isHostedDeployment("localhost")).toBe(false);
    expect(isHostedDeployment("127.0.0.1")).toBe(false);
    expect(isHostedDeployment("evil.web.app.evil.com")).toBe(false);
  });
});

describe("resolveApiBase", () => {
  it("hosted deployments use the loopback backend WITH the /api prefix", () => {
    const base = resolveApiBase("ntk-api-tester.web.app");
    expect(base).toBe("http://127.0.0.1:3001/api");
    expect(base.endsWith("/api")).toBe(true);
    expect(LOCAL_API_ROOT.endsWith("/api")).toBe(true);
  });

  it("local development keeps the relative /api base", () => {
    expect(resolveApiBase("localhost")).toBe("/api");
    expect(resolveApiBase("127.0.0.1")).toBe("/api");
  });
});
