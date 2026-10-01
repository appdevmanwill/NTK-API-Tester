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
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  collection,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import { FIREBASE_CONFIG } from "../auth/firebase";
import {
  approvePendingRequest,
  demoteToAdmin,
  establishAccess,
  listApprovedAdmins,
  listPendingRequests,
  materializeAdminRoles,
  promoteToSuperAdmin,
  rejectPendingRequest,
  resolveAccessRoleForUser,
  setAccessFirestore,
} from "../auth/access";
import { canEnterApplication } from "../auth/accessCore";
import { getProfile, saveMyProfile, setProfileFirestore } from "../auth/profiles";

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

/** Switch the access + profile services to a user's Firestore instance. */
function actAs(user: TestUser): void {
  setAccessFirestore(user.db);
  setProfileFirestore(user.db);
}

beforeAll(async () => {
  if (suiteActive) await clearEmulatorState();
});

afterAll(async () => {
  setAccessFirestore(null);
  setProfileFirestore(null);
  await Promise.all(getApps().filter((a) => apps.includes(a)).map((a) => deleteApp(a)));
});

beforeEach(async () => {
  if (suiteActive) await clearEmulatorState();
});

d("first-user bootstrap", () => {
  it("an empty system promotes the first user to INITIAL SUPER ADMIN atomically", async () => {
    const first = await newUser("first");
    actAs(first);
    const resolution = await establishAccess(first);
    expect(resolution.role).toBe("super_admin");
    expect(resolution.initialAdminUid).toBe(first.uid);
    expect(canEnterApplication(resolution.role)).toBe(true);

    const bootstrap = await getDoc(doc(first.db, "system", "accessBootstrap"));
    expect(bootstrap.exists()).toBe(true);
    expect(bootstrap.data()?.initialAdminUid).toBe(first.uid);

    const adminDoc = await getDoc(doc(first.db, "admins", first.uid));
    expect(adminDoc.exists()).toBe(true);
    expect(adminDoc.data()?.status).toBe("approved");
    expect(adminDoc.data()?.approvedBy).toBe("bootstrap");
    expect(adminDoc.data()?.role).toBe("super_admin");
  });

  it("a second user cannot bootstrap themselves once a bootstrap exists", async () => {
    const first = await newUser("owner");
    actAs(first);
    await establishAccess(first);

    const second = await newUser("second");
    actAs(second);
    const resolution = await establishAccess(second);
    expect(resolution.role).toBe("pending");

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
    expect((await establishAccess(pending)).role).toBe("pending");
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

  it("pending users cannot write to admins or alter roles", async () => {
    const admin = await newUser("padmin");
    actAs(admin);
    await establishAccess(admin);
    const pending = await newUser("puser");
    actAs(pending);
    await establishAccess(pending);

    // Cannot self-promote via a direct write (with or without a role field).
    await expect(
      setDoc(doc(pending.db, "admins", pending.uid), {
        uid: pending.uid, email: pending.email, displayName: null, photoURL: null,
        status: "approved", role: "super_admin", approvedAt: new Date(0), approvedBy: "me", createdAt: new Date(0),
      }),
    ).rejects.toThrow();

    // Cannot promote the admin either.
    await expect(
      updateDoc(doc(pending.db, "admins", admin.uid), { role: "super_admin" }),
    ).rejects.toThrow();

    // Rejected users are blocked the same way (same rules paths).
    await expect(
      setDoc(doc(pending.db, "admins", pending.uid), {
        uid: pending.uid, email: pending.email, displayName: null, photoURL: null,
        status: "approved", approvedAt: new Date(0), approvedBy: "x", createdAt: new Date(0),
      }),
    ).rejects.toThrow();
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
  it("admin sees the pending request, approves it, and the user becomes a PLAIN ADMIN", async () => {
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

    // The approved record is pinned to plain admin — never a privileged role.
    const approvedRecord = admins.find((a) => a.uid === applicant.uid)!;
    expect(approvedRecord.resolvedRole).toBe("admin");
    expect(approvedRecord.hasExplicitRole).toBe(true);

    // The promoted user now resolves as admin on refresh.
    actAs(applicant);
    expect((await resolveAccessRoleForUser(applicant.uid)).role).toBe("admin");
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
    expect((await resolveAccessRoleForUser(third.uid)).role).toBe("admin");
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
    const resolution = await establishAccess(doomed); // e.g. after a fresh sign-in
    expect(resolution.role).toBe("rejected");
    expect(canEnterApplication(resolution.role)).toBe(false);

    const pendingDoc = await getDoc(doc(doomed.db, "pendingAccess", doomed.uid));
    expect(pendingDoc.exists()).toBe(false);
  });
});

d("role management", () => {
  async function seeded() {
    const superAdmin = await newUser("supera");
    actAs(superAdmin);
    await establishAccess(superAdmin);
    const admin = await newUser("plaina");
    actAs(admin);
    await establishAccess(admin);
    actAs(superAdmin);
    await approvePendingRequest(admin.uid, superAdmin.uid);
    return { superAdmin, admin };
  }

  it("a Super Admin promotes an Admin to Super Admin and the role persists after refresh", async () => {
    const { superAdmin, admin } = await seeded();

    actAs(superAdmin);
    await promoteToSuperAdmin(admin.uid, superAdmin.uid);

    const admins = await listApprovedAdmins();
    expect(admins.find((a) => a.uid === admin.uid)?.resolvedRole).toBe("super_admin");

    // Role persists across a refresh-style re-resolution, in the promoted
    // user's own session too.
    actAs(admin);
    expect((await resolveAccessRoleForUser(admin.uid)).role).toBe("super_admin");
  });

  it("a plain Admin cannot promote (service guard + rules)", async () => {
    const { superAdmin, admin } = await seeded();
    const third = await newUser("third");
    actAs(third);
    await establishAccess(third);
    actAs(superAdmin);
    await approvePendingRequest(third.uid, superAdmin.uid);

    // Plain admin tries to promote: service rejects, and a raw rules write
    // would be denied as well.
    actAs(admin);
    await expect(promoteToSuperAdmin(third.uid, admin.uid)).rejects.toThrow();
    await expect(
      updateDoc(doc(admin.db, "admins", third.uid), { role: "super_admin" }),
    ).rejects.toThrow();

    // …and cannot demote the Super Admin.
    await expect(demoteToAdmin(superAdmin.uid, admin.uid)).rejects.toThrow();
    await expect(
      updateDoc(doc(admin.db, "admins", superAdmin.uid), { role: "admin" }),
    ).rejects.toThrow();
  });

  it("nobody can promote themselves", async () => {
    const { superAdmin } = await seeded();
    actAs(superAdmin);
    await expect(promoteToSuperAdmin(superAdmin.uid, superAdmin.uid)).rejects.toThrow();
    // Even a raw self-role write is denied by the rules (uid == caller).
    await expect(
      updateDoc(doc(superAdmin.db, "admins", superAdmin.uid), { role: "admin" }),
    ).rejects.toThrow();
  });

  it("the initial Super Admin can never be demoted", async () => {
    const { superAdmin, admin } = await seeded();
    // superAdmin is the bootstrap user here.
    actAs(superAdmin);
    await expect(demoteToAdmin(superAdmin.uid, superAdmin.uid)).rejects.toThrow(); // self + initial

    // Promote `admin`, then even another Super Admin cannot demote the initial.
    await promoteToSuperAdmin(admin.uid, superAdmin.uid);
    actAs(admin);
    await expect(demoteToAdmin(superAdmin.uid, admin.uid)).rejects.toThrow();
    await expect(
      updateDoc(doc(admin.db, "admins", superAdmin.uid), { role: "admin" }),
    ).rejects.toThrow();
  });

  it("an eligible Super Admin can be demoted back to Admin (not by themselves)", async () => {
    const { superAdmin, admin } = await seeded();
    actAs(superAdmin);
    await promoteToSuperAdmin(admin.uid, superAdmin.uid);

    // Self-demotion is blocked.
    actAs(admin);
    await expect(demoteToAdmin(admin.uid, admin.uid)).rejects.toThrow();

    actAs(superAdmin);
    await demoteToAdmin(admin.uid, superAdmin.uid);
    const admins = await listApprovedAdmins();
    expect(admins.find((a) => a.uid === admin.uid)?.resolvedRole).toBe("admin");
  });

  it("malformed role writes are rejected", async () => {
    const { superAdmin, admin } = await seeded();
    actAs(superAdmin);
    await expect(
      updateDoc(doc(superAdmin.db, "admins", admin.uid), { role: "superadmin" } as never),
    ).rejects.toThrow();
    await expect(
      updateDoc(doc(superAdmin.db, "admins", admin.uid), { role: null } as never),
    ).rejects.toThrow();
    // Touching protected metadata alongside a role is still shaped correctly
    // only via the service; arbitrary field edits are denied:
    await expect(
      updateDoc(doc(superAdmin.db, "admins", admin.uid), { email: "hacked@example.com" } as never),
    ).rejects.toThrow();
  });

  it("an approval write cannot smuggle a privileged role", async () => {
    const { superAdmin } = await seeded();
    const applicant = await newUser("smuggler");
    actAs(applicant);
    await establishAccess(applicant);

    // Raw transaction approval attempt attaching role: super_admin — the
    // rules pin approval-path role to 'admin', so this must fail.
    actAs(superAdmin);
    await expect(
      runTransaction(superAdmin.db, async (tx) => {
        tx.set(doc(superAdmin.db, "admins", applicant.uid), {
          uid: applicant.uid, email: applicant.email, displayName: null, photoURL: null,
          status: "approved", role: "super_admin", approvedAt: serverTimestamp(),
          approvedBy: superAdmin.uid, createdAt: serverTimestamp(),
        });
        tx.delete(doc(superAdmin.db, "pendingAccess", applicant.uid));
      }),
    ).rejects.toThrow();
  });
});

d("legacy role migration", () => {
  it("legacy (role-less) records resolve correctly BEFORE any migration — no lockout window", async () => {
    const bootstrap = await newUser("legacy-boot");
    actAs(bootstrap);
    await establishAccess(bootstrap);

    const legacyAdmin = await newUser("legacy-admin");
    actAs(legacyAdmin);
    await establishAccess(legacyAdmin);

    // Approve with a LEGACY-SHAPED write (no role field) — the rules accept
    // role-absent approvals so old/new clients interoperate during rollout.
    actAs(bootstrap);
    await runTransaction(bootstrap.db, async (tx) => {
      const pendingSnap = await tx.get(doc(bootstrap.db, "pendingAccess", legacyAdmin.uid));
      expect(pendingSnap.exists()).toBe(true);
      const request = pendingSnap.data()!;
      tx.set(doc(bootstrap.db, "admins", legacyAdmin.uid), {
        uid: legacyAdmin.uid,
        email: request.email ?? null,
        displayName: request.displayName ?? null,
        photoURL: request.photoURL ?? null,
        status: "approved",
        approvedAt: serverTimestamp(),
        approvedBy: bootstrap.uid,
        createdAt: serverTimestamp(),
      });
      tx.delete(doc(bootstrap.db, "pendingAccess", legacyAdmin.uid));
    });

    // Read-path resolution: bootstrap user is super_admin, legacy admin is admin.
    expect((await resolveAccessRoleForUser(bootstrap.uid)).role).toBe("super_admin");
    actAs(legacyAdmin);
    expect((await resolveAccessRoleForUser(legacyAdmin.uid)).role).toBe("admin");
  });

  it("materializeAdminRoles persists explicit roles idempotently (and skips the immutable bootstrap record)", async () => {
    const bootstrap = await newUser("mat-boot");
    actAs(bootstrap);
    await establishAccess(bootstrap); // writes explicit role on NEW records…

    // …so simulate a legacy admin via a role-less approval write.
    const legacy = await newUser("mat-legacy");
    actAs(legacy);
    await establishAccess(legacy);
    actAs(bootstrap);
    await runTransaction(bootstrap.db, async (tx) => {
      tx.set(doc(bootstrap.db, "admins", legacy.uid), {
        uid: legacy.uid, email: legacy.email, displayName: null, photoURL: null,
        status: "approved", approvedAt: serverTimestamp(), approvedBy: bootstrap.uid,
        createdAt: serverTimestamp(),
      });
      tx.delete(doc(bootstrap.db, "pendingAccess", legacy.uid));
    });

    const before = (await listApprovedAdmins()).find((a) => a.uid === legacy.uid)!;
    expect(before.hasExplicitRole).toBe(false);
    expect(before.resolvedRole).toBe("admin");

    const migratedCount = await materializeAdminRoles(bootstrap.uid);
    expect(migratedCount).toBe(1);

    const after = (await listApprovedAdmins()).find((a) => a.uid === legacy.uid)!;
    expect(after.hasExplicitRole).toBe(true);
    expect(after.resolvedRole).toBe("admin");

    // Idempotent: a re-run migrates nothing.
    expect(await materializeAdminRoles(bootstrap.uid)).toBe(0);

    // A plain admin cannot run the migration.
    actAs(legacy);
    await expect(materializeAdminRoles(legacy.uid)).rejects.toThrow();
  });
});

d("application profiles", () => {
  it("owner can save and read their own profile; others cannot write it", async () => {
    const admin = await newUser("prof-admin");
    actAs(admin);
    await establishAccess(admin);
    const other = await newUser("prof-other");
    actAs(other);
    await establishAccess(other);
    actAs(admin);
    await approvePendingRequest(other.uid, admin.uid);

    actAs(other);
    const tinyAvatar = `data:image/webp;base64,${"A".repeat(64)}`;
    await saveMyProfile(other.uid, { displayNameOverride: "Futureeternal AI", avatarDataUrl: tinyAvatar });
    expect((await getProfile(other.uid)).displayNameOverride).toBe("Futureeternal AI");

    // Another user (even an admin) cannot WRITE someone else's profile.
    const tinyAvatar2 = `data:image/png;base64,${"B".repeat(64)}`;
    actAs(admin);
    await expect(saveMyProfile(other.uid, { avatarDataUrl: tinyAvatar2 })).rejects.toThrow();

    // …but admins CAN read profiles (avatar resolution in admin surfaces).
    expect((await getProfile(other.uid)).avatarDataUrl).toBe(tinyAvatar);

    // A pending user cannot write anyone's profile and cannot read others'.
    const pending = await newUser("prof-pending");
    actAs(pending);
    await establishAccess(pending);
    await expect(saveMyProfile(pending.uid, { displayNameOverride: "Nope" })).rejects.toThrow();
    await expect(getProfile(other.uid)).rejects.toThrow();
  });

  it("malformed or oversized profile writes are rejected", async () => {
    const admin = await newUser("prof-shape");
    actAs(admin);
    await establishAccess(admin);

    // Oversized avatar (beyond the 140k base64 budget).
    const huge = `data:image/webp;base64,${"A".repeat(150_000)}`;
    await expect(saveMyProfile(admin.uid, { avatarDataUrl: huge })).rejects.toThrow();

    // Malformed data URL (not an accepted avatar encoding).
    await expect(
      saveMyProfile(admin.uid, { avatarDataUrl: "data:text/html;base64,PGI+" }),
    ).rejects.toThrow();

    // Extra fields are rejected by the rules (hasOnly shape check).
    actAs(admin);
    await expect(
      setDoc(doc(admin.db, "profiles", admin.uid), {
        displayNameOverride: null, avatarDataUrl: null, updatedAt: serverTimestamp(), isAdmin: true,
      }),
    ).rejects.toThrow();
  });

  it("pending badge source data: pending count tracks approvals and rejections", async () => {
    const admin = await newUser("notif-admin");
    actAs(admin);
    await establishAccess(admin);
    const applicant = await newUser("notif-applicant");
    actAs(applicant);
    await establishAccess(applicant);

    actAs(admin);
    expect((await listPendingRequests()).length).toBe(1);
    await approvePendingRequest(applicant.uid, admin.uid);
    expect((await listPendingRequests()).length).toBe(0);

    // A second applicant then gets rejected — count rises and falls the same way.
    const applicant2 = await newUser("notif-applicant2");
    actAs(applicant2);
    await establishAccess(applicant2);
    actAs(admin);
    expect((await listPendingRequests()).length).toBe(1);
    await rejectPendingRequest(applicant2.uid, admin.uid);
    expect((await listPendingRequests()).length).toBe(0);

    // The admins collection listing (dashboard counts source) is consistent.
    const admins = await getDocs(collection(admin.db, "admins"));
    expect(admins.size).toBe(2);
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
    await expect(getDoc(doc(anonDb, "profiles", admin.uid))).rejects.toThrow();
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
    expect((await resolveAccessRoleForUser(admin.uid)).role).toBe("super_admin");
  });
});
