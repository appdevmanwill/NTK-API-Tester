/**
 * End-to-end access-control tests against the Firebase EMULATORS
 * (Auth + Firestore) with the production firestore.rules loaded.
 *
 * Run via: npm run test:access   (root script wraps this in
 * `firebase emulators:exec --only auth,firestore`).
 *
 * The suite SKIPS automatically when the emulator is not running, so normal
 * test runs stay green. Test identities use Auth-emulator email/password
 * accounts purely as distinct uid holders — production sign-in remains
 * Google-only (the provider allow-list is enforced by the real project, not
 * by these rules).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deleteApp, getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
} from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, type Firestore } from "firebase/firestore";
import { FIREBASE_CONFIG } from "../auth/firebase";
import {
  approvePendingRequest,
  establishAccess,
  listApprovedAdmins,
  listPendingRequests,
  rejectPendingRequest,
  resolveAccessRoleForUser,
  setAccessFirestore,
} from "../auth/access";
import { canEnterApplication } from "../auth/accessCore";

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? "";
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? "demo-ntk";

const suiteActive = EMULATOR_HOST.length > 0;
const d = suiteActive ? describe : describe.skip;

const [fsHost, fsPortRaw] = EMULATOR_HOST.split(":");
const fsPort = Number(fsPortRaw ?? 8080);

interface TestUser {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
}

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

async function newUser(name: string): Promise<TestUser> {
  const app = initializeApp(
    { ...FIREBASE_CONFIG, projectId: PROJECT_ID },
    `test-${name}-${Math.random().toString(36).slice(2)}`,
  );
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const email = `${name}@access-test.example`;
  const credential = await createUserWithEmailAndPassword(auth, email, "test-password-123");
  const db = getFirestore(app);
  connectFirestoreEmulator(db, fsHost, fsPort);
  return {
    app, auth, db,
    uid: credential.user.uid,
    email,
    displayName: credential.user.displayName,
    photoURL: credential.user.photoURL,
  };
}

/** Switch the access service to a user's Firestore instance. */
function actAs(user: TestUser): void {
  setAccessFirestore(user.db);
}

beforeAll(async () => {
  if (suiteActive) await clearEmulatorState();
});

afterAll(async () => {
  setAccessFirestore(null);
  await Promise.all(getApps().filter((a) => apps.includes(a)).map((a) => deleteApp(a)));
});

beforeEach(async () => {
  if (suiteActive) await clearEmulatorState();
});

d("first-user bootstrap", () => {
  it("an empty system promotes the first Google-authenticated user to initial admin atomically", async () => {
    const first = await newUser("first");
    actAs(first);
    const role = await establishAccess(first);
    expect(role).toBe("admin");

    const bootstrap = await getDoc(doc(first.db, "system", "accessBootstrap"));
    expect(bootstrap.exists()).toBe(true);
    expect(bootstrap.data()?.initialAdminUid).toBe(first.uid);

    const adminDoc = await getDoc(doc(first.db, "admins", first.uid));
    expect(adminDoc.exists()).toBe(true);
    expect(adminDoc.data()?.status).toBe("approved");
    expect(adminDoc.data()?.approvedBy).toBe("bootstrap");
    expect(canEnterApplication(role)).toBe(true);
  });

  it("a second user cannot bootstrap themselves once a bootstrap exists", async () => {
    const first = await newUser("owner");
    actAs(first);
    await establishAccess(first);

    const second = await newUser("second");
    actAs(second);
    const role = await establishAccess(second);
    expect(role).toBe("pending");

    // Direct, non-transaction self-promotion attempts are rejected by rules.
    const adminDoc = doc(second.db, "admins", second.uid);
    await expect(
      setDoc(adminDoc, {
        uid: second.uid, email: second.email, displayName: null, photoURL: null,
        status: "approved", approvedAt: new Date(0), approvedBy: "bootstrap", createdAt: new Date(0),
      }),
    ).rejects.toThrow();

    // Even writing BOTH the bootstrap marker and an admin record in one
    // batch cannot succeed: the bootstrap create requires the creator to
    // already have an approved admin record staged for themselves, while the
    // admin create requires no bootstrap to exist — one of the two always
    // fails against the committed state.
    const bootstrapRef = doc(second.db, "system", "accessBootstrap");
    await expect(
      setDoc(bootstrapRef, { initialized: true, initialAdminUid: second.uid, createdAt: new Date(0) }),
    ).rejects.toThrow();
  });
});

d("pending users", () => {
  it("become pending, cannot read others' requests, and cannot reach the application", async () => {
    const admin = await newUser("admin1");
    actAs(admin);
    await establishAccess(admin);

    const pending = await newUser("pending1");
    actAs(pending);
    expect(await establishAccess(pending)).toBe("pending");
    expect(canEnterApplication("pending")).toBe(false);

    // Own pending record is readable…
    const own = await getDoc(doc(pending.db, "pendingAccess", pending.uid));
    expect(own.exists()).toBe(true);

    // …but an admin-only listing is denied, and reading another user's
    // pending record is denied.
    await expect(listPendingRequests()).rejects.toThrow();
    const victim = await newUser("victim");
    actAs(victim);
    await establishAccess(victim);
    actAs(pending);
    await expect(getDoc(doc(pending.db, "pendingAccess", victim.uid))).rejects.toThrow();
  });

  it("cannot write malformed requests (wrong status or extra fields)", async () => {
    const admin = await newUser("admin2");
    actAs(admin);
    await establishAccess(admin);
    const rogue = await newUser("rogue");
    actAs(rogue);

    await expect(
      setDoc(doc(rogue.db, "pendingAccess", rogue.uid), {
        uid: rogue.uid, email: rogue.email, displayName: null, photoURL: null,
        status: "approved", createdAt: new Date(0),
      }),
    ).rejects.toThrow();

    await expect(
      setDoc(doc(rogue.db, "pendingAccess", rogue.uid), {
        uid: rogue.uid, email: rogue.email, displayName: null, photoURL: null,
        status: "pending", role: "superadmin", createdAt: new Date(0),
      }),
    ).rejects.toThrow();
  });
});

d("admin approval workflow", () => {
  it("admin sees the pending request, approves it, and the user gains full access", async () => {
    const admin = await newUser("approver");
    actAs(admin);
    await establishAccess(admin);

    const applicant = await newUser("applicant");
    actAs(applicant);
    await establishAccess(applicant);

    actAs(admin);
    const pendingList = await listPendingRequests();
    expect(pendingList.map((p) => p.uid)).toContain(applicant.uid);

    await approvePendingRequest(applicant.uid, admin.uid);

    expect((await listPendingRequests()).map((p) => p.uid)).not.toContain(applicant.uid);
    const admins = await listApprovedAdmins();
    expect(admins.map((a) => a.uid)).toContain(applicant.uid);

    // The promoted user now resolves as admin on refresh.
    actAs(applicant);
    expect(await resolveAccessRoleForUser(applicant.uid)).toBe("admin");
    expect(canEnterApplication("admin")).toBe(true);
  });

  it("a newly approved admin can approve another pending admin (chain)", async () => {
    const first = await newUser("chain-first");
    actAs(first);
    await establishAccess(first);

    const second = await newUser("chain-second");
    actAs(second);
    await establishAccess(second);
    actAs(first);
    await approvePendingRequest(second.uid, first.uid);

    const third = await newUser("chain-third");
    actAs(third);
    await establishAccess(third);

    // second (admin now) approves third.
    actAs(second);
    await approvePendingRequest(third.uid, second.uid);
    actAs(third);
    expect(await resolveAccessRoleForUser(third.uid)).toBe("admin");
  });

  it("a non-admin cannot approve anyone", async () => {
    const admin = await newUser("gatekeeper");
    actAs(admin);
    await establishAccess(admin);
    const pleb = await newUser("pleb");
    actAs(pleb);
    await establishAccess(pleb);

    await expect(approvePendingRequest(pleb.uid, pleb.uid)).rejects.toThrow();
  });
});

d("rejection", () => {
  it("rejected user stays unauthorized and is not auto re-pended", async () => {
    const admin = await newUser("rejector");
    actAs(admin);
    await establishAccess(admin);
    const doomed = await newUser("doomed");
    actAs(doomed);
    await establishAccess(doomed);

    actAs(admin);
    await rejectPendingRequest(doomed.uid, admin.uid);

    actAs(doomed);
    const role = await establishAccess(doomed); // e.g. after a fresh sign-in
    expect(role).toBe("rejected");
    expect(canEnterApplication(role)).toBe(false);

    const pendingDoc = await getDoc(doc(doomed.db, "pendingAccess", doomed.uid));
    expect(pendingDoc.exists()).toBe(false);
  });
});

d("unauthenticated access", () => {
  it("anonymous clients can read nothing", async () => {
    const admin = await newUser("anon-admin");
    actAs(admin);
    await establishAccess(admin);

    const anonApp = initializeApp(
      { ...FIREBASE_CONFIG, projectId: PROJECT_ID },
      `test-anon-${Math.random().toString(36).slice(2)}`,
    );
    apps.push(anonApp);
    const anonDb = getFirestore(anonApp);
    connectFirestoreEmulator(anonDb, fsHost, fsPort);
    await expect(getDoc(doc(anonDb, "admins", admin.uid))).rejects.toThrow();
    await expect(getDoc(doc(anonDb, "system", "accessBootstrap"))).rejects.toThrow();
    await expect(getDoc(doc(anonDb, "pendingAccess", "someone"))).rejects.toThrow();
  });
});

d("session behavior", () => {
  it("refresh-style re-auth keeps identity and role; sign-out works", async () => {
    const admin = await newUser("session");
    actAs(admin);
    await establishAccess(admin);

    // Simulate a page refresh: same app, sign out and sign back in.
    await signOut(admin.auth);
    expect(admin.auth.currentUser).toBeNull();

    await signInWithEmailAndPassword(admin.auth, admin.email, "test-password-123");
    expect(admin.auth.currentUser?.uid).toBe(admin.uid);
    expect(await resolveAccessRoleForUser(admin.uid)).toBe("admin");
  });
});
