/**
 * End-to-end backend admin-authorization tests against the Firebase
 * EMULATORS (Auth + Firestore) with the production firestore.rules loaded.
 *
 * This suite proves the LOCAL BACKEND's authorization layer — not the
 * frontend: the middleware's default admin-membership checker performs a
 * REAL Firestore REST read of admins/{uid} WITH the caller's ID token, so
 * the security rules evaluate the request exactly as they would in
 * production. Identity (RS256) verification is covered separately with real
 * cryptography in the server unit tests; here a decoding stub stands in so
 * the rules-evaluated authorization can be observed end to end.
 *
 * Run via the root `npm run test:access` script; skips when the emulator
 * is absent.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express, { type Request, type Response } from "express";
import request from "supertest";
import { deleteApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  type Auth,
} from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { FIREBASE_CONFIG } from "../auth/firebase";
import {
  approvePendingRequest,
  establishAccess,
  rejectPendingRequest,
  setAccessFirestore,
} from "../auth/access";

// Server middleware under test (source of truth — no reimplementation).
import { requireFirebaseAuthForHosted } from "../../../server/src/middleware/require-firebase-auth.js";
import { createFirebaseTokenVerifier, FirebaseTokenError, type FirebaseTokenVerifier } from "../../../server/src/services/firebase-token-verifier.js";
import { createAdminMembershipChecker } from "../../../server/src/services/admin-membership.js";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? "";
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? "demo-ntk";
const HOSTED_ORIGIN = "https://ntk-api-tester.web.app";

const suiteActive = EMULATOR_HOST.length > 0;
const d = suiteActive ? describe : describe.skip;
const [fsHost, fsPortRaw] = EMULATOR_HOST.split(":");
const fsPort = Number(fsPortRaw ?? 8080);

const apps: FirebaseApp[] = [];

async function clearEmulatorState(): Promise<void> {
  await fetch(
    `http://${EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: "DELETE" },
  );
  await fetch(`http://${AUTH_EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/accounts`, {
    method: "DELETE",
  });
}

interface ProbeUser {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  uid: string;
  displayName: string | null;
  photoURL: string | null;
  email: string;
  idToken: string;
}

async function newUser(name: string): Promise<ProbeUser> {
  const app = initializeApp(
    { ...FIREBASE_CONFIG, projectId: PROJECT_ID },
    `backend-${name}-${Math.random().toString(36).slice(2)}`,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const email = `${name}@backend-test.example`;
  const credential = await createUserWithEmailAndPassword(auth, email, "test-password-123");
  const db = getFirestore(app);
  connectFirestoreEmulator(db, fsHost, fsPort);
  return {
    app,
    auth,
    db,
    uid: credential.user.uid,
    email,
    displayName: null,
    photoURL: null,
    idToken: await credential.user.getIdToken(),
  };
}

/**
 * Identity stub mirroring what real RS256 verification establishes: the
 * subject comes ONLY from the verified token — never from request input.
 */
function decodingVerifier(): FirebaseTokenVerifier {
  return {
    async verify(token: string) {
      const parts = token.split(".");
      if (parts.length !== 3) throw new FirebaseTokenError("Malformed token");
      let payload: { sub?: string; email?: string; iss?: string; aud?: string; exp?: number };
      try {
        payload = JSON.parse(
          Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
        );
      } catch {
        throw new FirebaseTokenError("Malformed token");
      }
      if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) {
        throw new FirebaseTokenError("Invalid issuer");
      }
      if (payload.aud !== PROJECT_ID) throw new FirebaseTokenError("Invalid audience");
      if (typeof payload.exp === "number" && payload.exp <= Math.floor(Date.now() / 1000)) {
        throw new FirebaseTokenError("Token expired");
      }
      if (typeof payload.sub !== "string" || payload.sub.length === 0) {
        throw new FirebaseTokenError("Invalid subject");
      }
      return { uid: payload.sub, email: payload.email ?? null };
    },
  };
}

function probeApp(env: NodeJS.ProcessEnv = {}, verifier: FirebaseTokenVerifier = decodingVerifier()) {
  const app = express();
  app.use(requireFirebaseAuthForHosted(env, {
    verifier,
    adminChecker: createAdminMembershipChecker(PROJECT_ID), // REAL REST lookup
  }));
  app.get("/api/probe", (req: Request, res: Response) => {
    res.json({ ok: true, uid: req.firebaseUid ?? null });
  });
  return app;
}

let admin: ProbeUser;
let pending: ProbeUser;
let rejected: ProbeUser;

beforeAll(async () => {
  if (!suiteActive) return;
  await clearEmulatorState();

  // Seed a real authorization state through the rules-compliant client flow.
  admin = await newUser("root-admin");
  setAccessFirestore(admin.db);
  await establishAccess(admin);

  pending = await newUser("wants-in");
  setAccessFirestore(pending.db);
  await establishAccess(pending);

  rejected = await newUser("turned-away");
  setAccessFirestore(rejected.db);
  await establishAccess(rejected);

  setAccessFirestore(admin.db);
  await rejectPendingRequest(rejected.uid, admin.uid);
});

afterAll(async () => {
  setAccessFirestore(null);
  await Promise.all(getApps().filter((a) => apps.includes(a)).map((a) => deleteApp(a)));
});

d("backend admin authorization (rules-evaluated REST lookup)", () => {
  it("401 without a token", async () => {
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN);
    expect(res.status).toBe(401);
  });

  it("401 for an invalid token", async () => {
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", "Bearer garbage.token.here");
    expect(res.status).toBe(401);
  });

  it("401 for a token from the wrong Firebase project (audience)", async () => {
    const wrongProjectToken = `${b64u(JSON.stringify({ alg: "none" }))}.${b64u(
      JSON.stringify({
        iss: "https://securetoken.google.com/other-project",
        aud: "other-project",
        sub: admin.uid,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 1000,
      }),
    )}.sig`;
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${wrongProjectToken}`);
    expect(res.status).toBe(401);
  });

  it("403 for a valid identity with NO admins record", async () => {
    const stranger = await newUser("stranger");
    setAccessFirestore(stranger.db);
    await establishAccess(stranger); // -> pending

    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${stranger.idToken}`);
    expect(res.status).toBe(403);
  });

  it("403 for a PENDING user with a perfectly valid identity", async () => {
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${pending.idToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/approval/i);
  });

  it("403 for a REJECTED user", async () => {
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${rejected.idToken}`);
    expect(res.status).toBe(403);
  });

  it("200 for an APPROVED admin, with the verified uid attached", async () => {
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${admin.idToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, uid: admin.uid });
  });

  it("approving a pending user unlocks the backend on their next request", async () => {
    const candidate = await newUser("late-approval");
    setAccessFirestore(candidate.db);
    await establishAccess(candidate); // -> pending

    const denied = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${candidate.idToken}`);
    expect(denied.status).toBe(403);

    setAccessFirestore(admin.db);
    await approvePendingRequest(candidate.uid, admin.uid);

    const freshToken = await candidate.auth.currentUser!.getIdToken(true);
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${freshToken}`);
    expect(res.status).toBe(200);
  });

  it("503 (fail closed) when the Firestore lookup is unreachable", async () => {
    const realHost = process.env.FIRESTORE_EMULATOR_HOST;
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:9"; // nothing listening
    try {
      const res = await request(probeApp())
        .get("/api/probe")
        .set("Origin", HOSTED_ORIGIN)
        .set("Authorization", `Bearer ${admin.idToken}`);
      expect(res.status).toBe(503);
    } finally {
      process.env.FIRESTORE_EMULATOR_HOST = realHost;
    }
  });

  it("local trusted mode: origin-less requests still pass without any token", async () => {
    const res = await request(probeApp()).get("/api/probe");
    expect(res.status).toBe(200);
  });

  it("direct API access cannot bypass frontend approval (backend denies independently)", async () => {
    // The pending user hits the API directly — no AuthGate involved.
    const res = await request(probeApp())
      .get("/api/probe")
      .set("Origin", HOSTED_ORIGIN)
      .set("Authorization", `Bearer ${pending.idToken}`);
    expect([403]).toContain(res.status);
  });
});

function b64u(input: string): string {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
