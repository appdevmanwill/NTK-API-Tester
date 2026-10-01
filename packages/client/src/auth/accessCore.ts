/**
 * Pure access-control decision helpers (no Firebase imports).
 *
 * Kept free of SDK dependencies so the authorization state machine can be
 * unit-tested without emulators. The Firestore glue in access.ts maps raw
 * document snapshots onto these inputs.
 *
 * Role model (backward compatible with pre-role production records):
 *   super_admin  — the initial bootstrap owner plus explicitly promoted admins
 *   admin        — every other approved account
 * Legacy admin documents written before the `role` field existed resolve by
 * the bootstrap marker: uid == system/accessBootstrap.initialAdminUid is the
 * initial Super Admin; every other legacy admin resolves to plain admin.
 */

export type AdminRole = "admin" | "super_admin";

/** Role resolved for a signed-in user (gate screen decision). */
export type AccessRole = AdminRole | "pending" | "rejected";

/** Raw shape of a stored role value (before validation). */
type RoleLike = unknown;

/** Only these role strings may ever be persisted or trusted. */
export const ADMIN_ROLES: readonly AdminRole[] = ["admin", "super_admin"];

export function isValidAdminRole(value: RoleLike): value is AdminRole {
  return value === "admin" || value === "super_admin";
}

/** Minimal safe shape of an authorization record (admins/pending/rejected). */
export interface AccessRecord {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  status: "approved" | "pending" | "rejected";
  /** Explicit persisted role (absent on legacy pre-role records). */
  role?: AdminRole | null;
  createdAt?: unknown;
  approvedAt?: unknown;
  approvedBy?: string | null;
  rejectedBy?: string | null;
  promotedAt?: unknown;
  promotedBy?: string | null;
}

export interface AccessDocs {
  adminDoc: AccessRecord | null;
  pendingDoc: AccessRecord | null;
  rejectedDoc: AccessRecord | null;
}

/** Result of resolving a signed-in user's authorization state. */
export interface AccessResolution {
  role: AccessRole | "unsubmitted";
  /** uid of the initial bootstrap Super Admin (from system/accessBootstrap). */
  initialAdminUid: string | null;
}

/**
 * Decide the gate screen for a signed-in user. Priority:
 * 1. approved admin record  -> full application access (super_admin or admin);
 * 2. rejected record        -> locked "not approved" screen (no auto re-pending);
 * 3. pending record         -> "awaiting approval" screen;
 * 4. nothing yet            -> the caller must (re)submit an access request.
 */
export function resolveAccessRole(
  docs: AccessDocs,
  initialAdminUid: string | null = null,
): AccessRole | "unsubmitted" {
  if (docs.adminDoc && docs.adminDoc.status === "approved") {
    return resolveAdminRole(docs.adminDoc, initialAdminUid) ?? "admin";
  }
  if (docs.rejectedDoc) return "rejected";
  if (docs.pendingDoc) return "pending";
  return "unsubmitted";
}

/**
 * Resolve the ADMIN ROLE of an approved admin record.
 *
 *   explicit valid `role` field  -> that role (authoritative once materialized);
 *   legacy record (no role)      -> super_admin when the record belongs to the
 *                                   initial bootstrap uid, otherwise admin;
 *   null record                  -> null (not an admin at all).
 */
export function resolveAdminRole(
  adminDoc: AccessRecord | null,
  initialAdminUid: string | null,
): AdminRole | null {
  if (!adminDoc || adminDoc.status !== "approved") return null;
  if (isValidAdminRole(adminDoc.role)) return adminDoc.role;
  if (initialAdminUid !== null && adminDoc.uid === initialAdminUid) return "super_admin";
  return "admin";
}

/** True when this uid is the protected initial bootstrap Super Admin. */
export function isInitialSuperAdmin(uid: string | null | undefined, initialAdminUid: string | null): boolean {
  return uid !== null && uid !== undefined && uid !== "" && uid === initialAdminUid;
}

/** Only an approved admin (either role) may render the main application routes. */
export function canEnterApplication(role: unknown): role is AdminRole {
  return role === "admin" || role === "super_admin";
}

/** Super Admins may manage roles (promote/demote); plain admins may not. */
export function canManageRoles(role: unknown): boolean {
  return role === "super_admin";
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

/**
 * Reject any write attempt carrying unexpected fields (client-side mirror of
 * rules). `role` is legal on admin documents; the rules pin its VALUE per
 * write path (bootstrap -> super_admin, approval -> admin), and promotion
 * updates may only touch role-management fields.
 */
const ADMIN_FIELDS = new Set([
  "uid", "email", "displayName", "photoURL", "status", "approvedAt", "approvedBy", "createdAt",
  "role", "promotedAt", "promotedBy", "updatedAt",
]);
const PENDING_FIELDS = new Set(["uid", "email", "displayName", "photoURL", "status", "createdAt"]);
const REJECTED_FIELDS = new Set(["uid", "email", "displayName", "photoURL", "status", "rejectedBy", "createdAt"]);

export function hasOnlyAllowedFields(record: Record<string, unknown>, kind: "admin" | "pending" | "rejected"): boolean {
  const allowed = kind === "admin" ? ADMIN_FIELDS : kind === "pending" ? PENDING_FIELDS : REJECTED_FIELDS;
  return Object.keys(record).every((key) => allowed.has(key));
}

/** Allowed shape of a profiles/{uid} application profile document. */
export interface AppProfile {
  displayNameOverride: string | null;
  avatarDataUrl: string | null;
  updatedAt?: unknown;
}

export const PROFILE_FIELDS: readonly string[] = ["displayNameOverride", "avatarDataUrl", "updatedAt"];

/** Maximum persisted avatar size (base64 characters) — rules enforce ~140 KB. */
export const MAX_AVATAR_DATA_URL_LENGTH = 140_000;

/** Target encoded avatar budget before persisting (bytes of the data URL). */
export const TARGET_AVATAR_BYTES = 100_000;

/** Accepted client-side avatar image MIME types. */
export const ACCEPTED_AVATAR_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

/** Only data: URLs of accepted avatar encodings may be persisted. */
export function isAcceptableAvatarDataUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (value.length > MAX_AVATAR_DATA_URL_LENGTH) return false;
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}
