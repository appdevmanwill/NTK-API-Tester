/**
 * Firestore authorization service (Spark-only, quota-conscious).
 *
 * Collections (safe identity metadata only — never tokens or provider keys):
 *   system/accessBootstrap  { initialized, initialAdminUid, createdAt }
 *   admins/{uid}            approved admin records (+ persisted role)
 *   pendingAccess/{uid}     access requests awaiting approval
 *   rejectedAccess/{uid}    requests an admin has rejected
 *   profiles/{uid}          application profile overrides (see profiles.ts)
 *
 * Firestore Security Rules independently enforce every write below; this
 * module is the client glue, not the security boundary.
 *
 * Role model (backward compatible): legacy admin records without an explicit
 * `role` resolve via system/accessBootstrap.initialAdminUid — that uid is the
 * initial SUPER ADMIN, every other legacy admin is a plain ADMIN.
 * `materializeAdminRoles` persists those resolved roles so every production
 * record eventually carries an explicit role (idempotent, re-runnable).
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type Firestore,
  type Transaction,
} from "firebase/firestore";
import type { AccessRecord, AccessResolution, AdminRole } from "./accessCore";
import {
  isInitialSuperAdmin,
  isValidAdminRole,
  resolveAccessRole,
  resolveAdminRole,
  safeIdentityFields,
} from "./accessCore";
import { getFirebaseApp } from "./firebase";
import { getFirestore } from "firebase/firestore";

export type { AccessRecord, AccessResolution, AccessRole, AdminRole } from "./accessCore";

/** Signed-in user shape needed to request access (safe fields only). */
export interface AccessUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

let firestore: Firestore | null = null;

function db(): Firestore {
  firestore ??= getFirestore(getFirebaseApp());
  return firestore;
}

/** Allow tests to inject an emulator-backed instance. */
export function setAccessFirestore(instance: Firestore | null): void {
  firestore = instance;
}

function toRecord(snapshot: { exists(): boolean; data(): Record<string, unknown> | undefined }): AccessRecord | null {
  if (!snapshot.exists() || !snapshot.data()) return null;
  const d = snapshot.data()!;
  const rawRole = d.role;
  return {
    uid: String(d.uid ?? ""),
    email: (d.email as string | null) ?? null,
    displayName: (d.displayName as string | null) ?? null,
    photoURL: (d.photoURL as string | null) ?? null,
    status: (d.status as AccessRecord["status"]) ?? "pending",
    role: isValidAdminRole(rawRole) ? rawRole : null,
    createdAt: d.createdAt,
    approvedAt: d.approvedAt,
    approvedBy: (d.approvedBy as string | null) ?? null,
    rejectedBy: (d.rejectedBy as string | null) ?? null,
    promotedAt: d.promotedAt,
    promotedBy: (d.promotedBy as string | null) ?? null,
  };
}

function bootstrapUidFrom(data: Record<string, unknown> | undefined): string | null {
  const uid = data?.initialAdminUid;
  return typeof uid === "string" && uid.length > 0 ? uid : null;
}

/** Read the initial bootstrap Super Admin uid (safe metadata, signed-in read). */
export async function getInitialAdminUid(): Promise<string | null> {
  const snap = await getDoc(doc(db(), "system", "accessBootstrap"));
  return bootstrapUidFrom(snap.data());
}

/**
 * Atomically establish the user's authorization state after Google sign-in:
 *
 *  - empty system  -> this user claims INITIAL SUPER ADMIN (single transaction
 *    writes both the bootstrap marker and their admins record — the rules
 *    reject any non-atomic or second claim);
 *  - already admin -> no writes (role resolved from the record + bootstrap);
 *  - otherwise     -> create their pendingAccess request if absent.
 *
 * Returns the resulting role resolution for the gate UI.
 */
export async function establishAccess(user: AccessUser): Promise<AccessResolution> {
  const database = db();
  const bootstrapRef = doc(database, "system", "accessBootstrap");
  const adminRef = doc(database, "admins", user.uid);
  const pendingRef = doc(database, "pendingAccess", user.uid);
  const rejectedRef = doc(database, "rejectedAccess", user.uid);

  const resolution = await runTransaction(database, async (tx) => {
    const [bootstrapSnap, adminSnap, pendingSnap, rejectedSnap] = await Promise.all([
      tx.get(bootstrapRef),
      tx.get(adminRef),
      tx.get(pendingRef),
      tx.get(rejectedRef),
    ]);

    const initialAdminUid = bootstrapUidFrom(bootstrapSnap.data());

    if (!bootstrapSnap.exists() && !adminSnap.exists()) {
      const now = serverTimestamp();
      tx.set(bootstrapRef, { initialized: true, initialAdminUid: user.uid, createdAt: now });
      tx.set(adminRef, {
        ...safeIdentityFields(user),
        status: "approved",
        role: "super_admin",
        approvedAt: now,
        approvedBy: "bootstrap",
        createdAt: now,
      });
      return { role: "super_admin" as const, initialAdminUid: user.uid };
    }

    if (adminSnap.exists()) {
      const record = toRecord(adminSnap);
      return {
        role: resolveAdminRole(record, initialAdminUid) ?? "admin",
        initialAdminUid,
      };
    }

    // A rejected user stays rejected — no automatic re-submission.
    if (rejectedSnap.exists()) return { role: "rejected" as const, initialAdminUid };

    if (!pendingSnap.exists()) {
      tx.set(pendingRef, {
        ...safeIdentityFields(user),
        status: "pending",
        createdAt: serverTimestamp(),
      });
    }
    return { role: "pending" as const, initialAdminUid };
  });

  return resolution;
}

/** Read-only role resolution used on refresh (no writes). */
export async function resolveAccessRoleForUser(uid: string): Promise<AccessResolution> {
  const database = db();
  const [bootstrapSnap, adminSnap, rejectedSnap, pendingSnap] = await Promise.all([
    getDoc(doc(database, "system", "accessBootstrap")),
    getDoc(doc(database, "admins", uid)),
    getDoc(doc(database, "rejectedAccess", uid)),
    getDoc(doc(database, "pendingAccess", uid)),
  ]);
  const initialAdminUid = bootstrapUidFrom(bootstrapSnap.data());
  const role = resolveAccessRole(
    {
      adminDoc: toRecord(adminSnap),
      rejectedDoc: toRecord(rejectedSnap),
      pendingDoc: toRecord(pendingSnap),
    },
    initialAdminUid,
  );
  return { role, initialAdminUid };
}

export interface AdminListItem extends AccessRecord {
  approvedAtDate: Date | null;
  /** Resolved role (explicit or legacy-inferred). */
  resolvedRole: AdminRole;
  /** True when the record carries an explicit persisted role field. */
  hasExplicitRole: boolean;
  /** True for the protected initial bootstrap Super Admin. */
  isInitialSuperAdmin: boolean;
}

export interface PendingListItem extends AccessRecord {
  requestedAtDate: Date | null;
}

function tsToDate(value: unknown): Date | null {
  return value instanceof Timestamp ? value.toDate() : null;
}

/** List pending access requests (admin only; on-demand read). */
export async function listPendingRequests(): Promise<PendingListItem[]> {
  const snap = await getDocs(collection(db(), "pendingAccess"));
  return snap.docs
    .map((d) => toRecord(d))
    .filter((r): r is AccessRecord => r !== null)
    .map((r) => ({ ...r, requestedAtDate: tsToDate(r.createdAt) }))
    .sort((a, b) => (b.requestedAtDate?.getTime() ?? 0) - (a.requestedAtDate?.getTime() ?? 0));
}

/** List approved admins with resolved roles (admin only; on-demand read). */
export async function listApprovedAdmins(): Promise<AdminListItem[]> {
  const database = db();
  const [adminsSnap, bootstrapSnap] = await Promise.all([
    getDocs(collection(database, "admins")),
    getDoc(doc(database, "system", "accessBootstrap")),
  ]);
  const initialAdminUid = bootstrapUidFrom(bootstrapSnap.data());
  return adminsSnap.docs
    .map((d) => toRecord(d))
    .filter((r): r is AccessRecord => r !== null)
    .map((r) => ({
      ...r,
      approvedAtDate: tsToDate(r.approvedAt ?? r.createdAt),
      resolvedRole: resolveAdminRole(r, initialAdminUid) ?? "admin",
      hasExplicitRole: r.role !== null && r.role !== undefined,
      isInitialSuperAdmin: isInitialSuperAdmin(r.uid, initialAdminUid),
    }))
    .sort((a, b) => (a.approvedAtDate?.getTime() ?? 0) - (b.approvedAtDate?.getTime() ?? 0));
}

/**
 * Approve a pending request (admin only). A single transaction promotes the
 * admins record — with role pinned to plain ADMIN by the rules — and removes
 * the request, so a user can never be approved without their request being
 * consumed (rules enforce both writes).
 */
export async function approvePendingRequest(uid: string, approverUid: string): Promise<void> {
  const database = db();
  await runTransaction(database, async (tx) => {
    const pendingSnap = await tx.get(doc(database, "pendingAccess", uid));
    if (!pendingSnap.exists()) throw new Error("No pending request for this user");
    const request = pendingSnap.data()!;
    const now = serverTimestamp();
    tx.set(doc(database, "admins", uid), {
      uid,
      email: request.email ?? null,
      displayName: request.displayName ?? null,
      photoURL: request.photoURL ?? null,
      status: "approved",
      role: "admin",
      approvedAt: now,
      approvedBy: approverUid,
      createdAt: now,
    });
    tx.delete(doc(database, "pendingAccess", uid));
  });
}

/**
 * Reject a pending request (admin only): records the rejection (so the user
 * sees a locked screen, not a fresh prompt) and consumes the request.
 */
export async function rejectPendingRequest(uid: string, rejectedBy: string): Promise<void> {
  const database = db();
  await runTransaction(database, async (tx) => {
    const pendingSnap = await tx.get(doc(database, "pendingAccess", uid));
    if (!pendingSnap.exists()) throw new Error("No pending request for this user");
    const request = pendingSnap.data()!;
    tx.set(doc(database, "rejectedAccess", uid), {
      uid,
      email: request.email ?? null,
      displayName: request.displayName ?? null,
      photoURL: request.photoURL ?? null,
      status: "rejected",
      rejectedBy,
      createdAt: serverTimestamp(),
    });
    tx.delete(doc(database, "pendingAccess", uid));
  });
}

/** Shared transaction prologue: verify the actor is a Super Admin. */
async function requireSuperAdminTx(
  tx: Transaction,
  database: Firestore,
  actorUid: string,
): Promise<{ initialAdminUid: string | null }> {
  const [bootstrapSnap, actorSnap] = await Promise.all([
    tx.get(doc(database, "system", "accessBootstrap")),
    tx.get(doc(database, "admins", actorUid)),
  ]);
  const initialAdminUid = bootstrapUidFrom(bootstrapSnap.data());
  const actorRole = resolveAdminRole(toRecord(actorSnap), initialAdminUid);
  if (actorRole !== "super_admin") {
    throw new Error("Only a Super Admin may manage administrator roles.");
  }
  return { initialAdminUid };
}

/**
 * Promote an approved Admin to Super Admin (Super Admin only). The rules
 * independently reject any attempt by a plain admin, any self-promotion, and
 * any write touching fields other than the role-management metadata.
 */
export async function promoteToSuperAdmin(uid: string, promoterUid: string): Promise<void> {
  if (uid === promoterUid) throw new Error("You cannot promote yourself.");
  const database = db();
  await runTransaction(database, async (tx) => {
    const { initialAdminUid } = await requireSuperAdminTx(tx, database, promoterUid);
    const targetSnap = await tx.get(doc(database, "admins", uid));
    const target = toRecord(targetSnap);
    const targetRole = resolveAdminRole(target, initialAdminUid);
    if (targetRole !== "admin") throw new Error("Only an approved Admin can be promoted.");
    const now = serverTimestamp();
    tx.update(doc(database, "admins", uid), {
      role: "super_admin",
      promotedAt: now,
      promotedBy: promoterUid,
      updatedAt: now,
    });
  });
}

/**
 * Demote an eligible Super Admin back to Admin (Super Admin only). The
 * initial bootstrap Super Admin can never be demoted, and nobody may demote
 * themselves — both are enforced here AND by the Firestore rules.
 */
export async function demoteToAdmin(uid: string, demoterUid: string): Promise<void> {
  if (uid === demoterUid) throw new Error("You cannot demote yourself.");
  if (isInitialSuperAdmin(uid, await getInitialAdminUid())) {
    throw new Error("The initial Super Admin cannot be demoted.");
  }
  const database = db();
  await runTransaction(database, async (tx) => {
    const { initialAdminUid } = await requireSuperAdminTx(tx, database, demoterUid);
    if (isInitialSuperAdmin(uid, initialAdminUid)) {
      throw new Error("The initial Super Admin cannot be demoted.");
    }
    const targetSnap = await tx.get(doc(database, "admins", uid));
    const target = toRecord(targetSnap);
    const targetRole = resolveAdminRole(target, initialAdminUid);
    if (targetRole !== "super_admin") throw new Error("Only a Super Admin can be demoted.");
    const now = serverTimestamp();
    tx.update(doc(database, "admins", uid), {
      role: "admin",
      promotedAt: now,
      promotedBy: demoterUid,
      updatedAt: now,
    });
  });
}

/**
 * Production migration: persist resolved roles onto legacy admin records that
 * predate the explicit `role` field.
 *
 *   bootstrap uid -> role: super_admin
 *   everyone else -> role: admin
 *
 * The initial bootstrap record itself is skipped: the rules keep it
 * permanently immutable and its role is derived from the bootstrap marker on
 * every read, forever. Idempotent (records that already carry a valid role
 * are skipped), safe to re-run, and non-destructive (identity/approval
 * fields are never touched — the rules only permit the role-management
 * fields on update). The read path resolves legacy records correctly even
 * BEFORE this runs, so there is no lockout window.
 */
export async function materializeAdminRoles(actorUid: string): Promise<number> {
  const database = db();
  // Upfront permission check: only a Super Admin may run the migration
  // (the rules enforce it per-write; this makes the intent explicit even
  // when there happens to be nothing left to migrate).
  const actor = await resolveAccessRoleForUser(actorUid);
  if (actor.role !== "super_admin") {
    throw new Error("Only a Super Admin may run the role migration.");
  }
  const admins = await listApprovedAdmins();
  const legacy = admins.filter((a) => !a.hasExplicitRole && !a.isInitialSuperAdmin);
  for (const admin of legacy) {
    await runTransaction(database, async (tx) => {
      const { initialAdminUid } = await requireSuperAdminTx(tx, database, actorUid);
      const fresh = toRecord(await tx.get(doc(database, "admins", admin.uid)));
      if (fresh === null || isValidAdminRole(fresh.role)) return; // already materialized
      const now = serverTimestamp();
      tx.update(doc(database, "admins", admin.uid), {
        role: resolveAdminRole(fresh, initialAdminUid) ?? "admin",
        promotedAt: now,
        promotedBy: actorUid,
        updatedAt: now,
      });
    });
  }
  return legacy.length;
}
