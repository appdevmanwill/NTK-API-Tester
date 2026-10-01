/**
 * Firestore authorization service (Spark-only, quota-conscious).
 *
 * Collections (safe identity metadata only — never tokens or provider keys):
 *   system/accessBootstrap  { initialized, initialAdminUid, createdAt }
 *   admins/{uid}            approved admin records
 *   pendingAccess/{uid}     access requests awaiting approval
 *   rejectedAccess/{uid}    requests an admin has rejected
 *
 * Firestore Security Rules independently enforce every write below; this
 * module is the client glue, not the security boundary.
 *
 * All reads are on-demand getDocs/getDoc — no persistent listeners, keeping
 * the deployment comfortably inside Spark's free quotas.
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
} from "firebase/firestore";
import type { AccessRecord, AccessRole } from "./accessCore";
import { resolveAccessRole, safeIdentityFields } from "./accessCore";
import { getFirebaseApp } from "./firebase";
import { getFirestore } from "firebase/firestore";

export type { AccessRecord, AccessRole } from "./accessCore";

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
  return {
    uid: String(d.uid ?? ""),
    email: (d.email as string | null) ?? null,
    displayName: (d.displayName as string | null) ?? null,
    photoURL: (d.photoURL as string | null) ?? null,
    status: (d.status as AccessRecord["status"]) ?? "pending",
    createdAt: d.createdAt,
    approvedAt: d.approvedAt,
    approvedBy: (d.approvedBy as string | null) ?? null,
    rejectedBy: (d.rejectedBy as string | null) ?? null,
  };
}

/**
 * Atomically establish the user's authorization state after Google sign-in:
 *
 *  - empty system  -> this user claims INITIAL ADMIN (single transaction
 *    writes both the bootstrap marker and their admins record — the rules
 *    reject any non-atomic or second claim);
 *  - already admin -> no writes;
 *  - otherwise     -> create their pendingAccess request if absent.
 *
 * Returns the resulting role for the gate UI.
 */
export async function establishAccess(user: AccessUser): Promise<AccessRole> {
  const database = db();
  const bootstrapRef = doc(database, "system", "accessBootstrap");
  const adminRef = doc(database, "admins", user.uid);
  const pendingRef = doc(database, "pendingAccess", user.uid);
  const rejectedRef = doc(database, "rejectedAccess", user.uid);

  const role: AccessRole = await runTransaction(database, async (tx) => {
    const [bootstrapSnap, adminSnap, pendingSnap, rejectedSnap] = await Promise.all([
      tx.get(bootstrapRef),
      tx.get(adminRef),
      tx.get(pendingRef),
      tx.get(rejectedRef),
    ]);

    if (!bootstrapSnap.exists() && !adminSnap.exists()) {
      const now = serverTimestamp();
      tx.set(bootstrapRef, { initialized: true, initialAdminUid: user.uid, createdAt: now });
      tx.set(adminRef, {
        ...safeIdentityFields(user),
        status: "approved",
        approvedAt: now,
        approvedBy: "bootstrap",
        createdAt: now,
      });
      return "admin";
    }

    if (adminSnap.exists()) return "admin";

    // A rejected user stays rejected — no automatic re-submission.
    if (rejectedSnap.exists()) return "rejected";

    if (!pendingSnap.exists()) {
      tx.set(pendingRef, {
        ...safeIdentityFields(user),
        status: "pending",
        createdAt: serverTimestamp(),
      });
    }
    return "pending";
  });

  return role;
}

/** Read-only role resolution used on refresh (no writes). */
export async function resolveAccessRoleForUser(uid: string): Promise<AccessRole | "unsubmitted"> {
  const database = db();
  const [adminSnap, rejectedSnap, pendingSnap] = await Promise.all([
    getDoc(doc(database, "admins", uid)),
    getDoc(doc(database, "rejectedAccess", uid)),
    getDoc(doc(database, "pendingAccess", uid)),
  ]);
  return resolveAccessRole({
    adminDoc: toRecord(adminSnap),
    rejectedDoc: toRecord(rejectedSnap),
    pendingDoc: toRecord(pendingSnap),
  });
}

export interface AdminListItem extends AccessRecord {
  approvedAtDate: Date | null;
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

/** List approved admins (admin only; on-demand read). */
export async function listApprovedAdmins(): Promise<AdminListItem[]> {
  const snap = await getDocs(collection(db(), "admins"));
  return snap.docs
    .map((d) => toRecord(d))
    .filter((r): r is AccessRecord => r !== null)
    .map((r) => ({ ...r, approvedAtDate: tsToDate(r.approvedAt ?? r.createdAt) }))
    .sort((a, b) => (a.approvedAtDate?.getTime() ?? 0) - (b.approvedAtDate?.getTime() ?? 0));
}

/**
 * Approve a pending request (admin only). A single transaction promotes the
 * admins record and removes the request, so a user can never be approved
 * without their request being consumed (rules enforce both writes).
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
