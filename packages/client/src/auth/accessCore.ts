/**
 * Pure access-control decision helpers (no Firebase imports).
 *
 * Kept free of SDK dependencies so the authorization state machine can be
 * unit-tested without emulators. The Firestore glue in access.ts maps raw
 * document snapshots onto these inputs.
 */

export type AccessRole = "admin" | "pending" | "rejected";

/** Minimal safe shape of an authorization record (admins/pending/rejected). */
export interface AccessRecord {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  status: "approved" | "pending" | "rejected";
  createdAt?: unknown;
  approvedAt?: unknown;
  approvedBy?: string | null;
  rejectedBy?: string | null;
}

export interface AccessDocs {
  adminDoc: AccessRecord | null;
  pendingDoc: AccessRecord | null;
  rejectedDoc: AccessRecord | null;
}

/**
 * Decide the gate screen for a signed-in user. Priority:
 * 1. approved admin record  -> full application access;
 * 2. rejected record        -> locked "not approved" screen (no auto re-pending);
 * 3. pending record         -> "awaiting approval" screen;
 * 4. nothing yet            -> the caller must (re)submit an access request.
 */
export function resolveAccessRole(docs: AccessDocs): AccessRole | "unsubmitted" {
  if (docs.adminDoc && docs.adminDoc.status === "approved") return "admin";
  if (docs.rejectedDoc) return "rejected";
  if (docs.pendingDoc) return "pending";
  return "unsubmitted";
}

/** Only an approved admin may render the main application routes. */
export function canEnterApplication(role: AccessRole | "unsubmitted"): boolean {
  return role === "admin";
}

/** Fields written to a pendingAccess request (validated again by rules). */
export function safeIdentityFields(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}): Pick<AccessRecord, "uid" | "email" | "displayName" | "photoURL"> {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

/** Reject any write attempt carrying unexpected fields (client-side mirror of rules). */
const ADMIN_FIELDS = new Set([
  "uid", "email", "displayName", "photoURL", "status", "approvedAt", "approvedBy", "createdAt",
]);
const PENDING_FIELDS = new Set(["uid", "email", "displayName", "photoURL", "status", "createdAt"]);
const REJECTED_FIELDS = new Set(["uid", "email", "displayName", "photoURL", "status", "rejectedBy", "createdAt"]);

export function hasOnlyAllowedFields(record: Record<string, unknown>, kind: "admin" | "pending" | "rejected"): boolean {
  const allowed = kind === "admin" ? ADMIN_FIELDS : kind === "pending" ? PENDING_FIELDS : REJECTED_FIELDS;
  return Object.keys(record).every((key) => allowed.has(key));
}
