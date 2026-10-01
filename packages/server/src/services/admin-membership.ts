/**
 * Approved-admin membership check for Firebase-authenticated requests.
 *
 * After the RS256 ID-token verification proves WHO the caller is, this
 * service proves they are an APPROVED ADMIN by reading their own
 * `admins/{uid}` document through the Firestore REST API **using the
 * caller's own ID token**. Because the request carries the user's token,
 * the production Firestore Security Rules participate directly in the
 * authorization decision:
 *
 *   allow get: if request.auth.uid == uid || isAdmin();
 *
 * A pending/rejected/nonexistent user's document read still succeeds only
 * for their own uid — but the document will be absent (pending/rejected
 * users have no admins record), which yields NOT_FOUND -> denied.
 *
 * Spark-compatible end to end: no Admin SDK, no service account, no
 * Cloud Functions, no billing — just a rules-evaluated document read.
 *
 * Failure semantics: any infrastructure failure (network, unexpected
 * Firestore status) throws AdminLookupUnavailableError so the caller FAILS
 * CLOSED. Only an explicit 200-with-status-approved is an affirmative
 * answer; a cached affirmative answer short-circuits the read (positive
 * cache only — approval cannot be revoked by current rules, and a pending
 * user who later gets approved benefits from no negative caching).
 */
export const FIRESTORE_API_BASE = "https://firestore.googleapis.com";

/** TTL for positive (approved-admin) lookups; negatives are never cached. */
export const ADMIN_CACHE_TTL_MS = 5 * 60 * 1000;

export class AdminLookupUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminLookupUnavailableError";
  }
}

export interface AdminMembershipChecker {
  /**
   * @returns true only when admins/{uid} exists and is status=approved.
   * @throws AdminLookupUnavailableError when the check could not be completed.
   */
  isApprovedAdmin(uid: string, idToken: string): Promise<boolean>;
}

export interface AdminMembershipDeps {
  /** Performs the rules-evaluated admins/{uid} document get. */
  fetchAdminDocStatus(projectId: string, uid: string, idToken: string): Promise<number>;
  now(): number;
}

interface FirestoreDocument {
  fields?: Record<string, { stringValue?: string }>;
}

/** Read at call time so tests/suites can start an emulator after import. */
function firestoreEmulatorHost(): string | undefined {
  return process.env.FIRESTORE_EMULATOR_HOST || undefined;
}

export function firestoreAdminDocUrl(projectId: string, uid: string): string {
  return (
    `${FIRESTORE_API_BASE}/v1/projects/${projectId}/databases/(default)/documents/admins/${uid}`
  );
}

async function fetchProdAdminDocStatus(projectId: string, uid: string, idToken: string): Promise<number> {
  const res = await fetch(firestoreAdminDocUrl(projectId, uid), {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  return res.status;
}

/**
 * Build an admin-membership checker. When FIRESTORE_EMULATOR_HOST is set
 * (Firebase Emulator Suite), lookups go to the local emulator's REST
 * endpoint instead of production — the same rules still apply there.
 */
export function createAdminMembershipChecker(
  projectId: string,
  deps: Partial<AdminMembershipDeps> = {},
): AdminMembershipChecker {
  const clock = deps.now ?? (() => Date.now());
  const fetchStatus =
    deps.fetchAdminDocStatus ??
    (async (proj: string, uid: string, idToken: string) => {
      // Emulator path: the emulator's REST endpoint applies the same rules.
      const emulatorHost = firestoreEmulatorHost();
      if (emulatorHost) {
        const res = await fetch(
          `http://${emulatorHost}/v1/projects/${proj}/databases/(default)/documents/admins/${uid}`,
          { headers: { Authorization: `Bearer ${idToken}` } },
        );
        return res.status;
      }
      return fetchProdAdminDocStatus(proj, uid, idToken);
    });

  const approvedCache = new Map<string, number>(); // uid -> verified-at (ms)

  return {
    async isApprovedAdmin(uid: string, idToken: string): Promise<boolean> {
      const cachedAt = approvedCache.get(uid);
      if (cachedAt !== undefined && clock() - cachedAt < ADMIN_CACHE_TTL_MS) {
        return true;
      }

      let status: number;
      try {
        status = await fetchStatus(projectId, uid, idToken);
      } catch {
        throw new AdminLookupUnavailableError("Admin verification unreachable");
      }

      if (status === 200) return true;
      if (status === 404) return false; // no admins/{uid}: pending, rejected, unknown
      // Anything else (401/403/5xx) means the check could not be completed
      // under the current token/transport — fail closed.
      throw new AdminLookupUnavailableError(`Admin verification returned HTTP ${status}`);
    },
  };
}

/** Parse a Firestore REST document response's status field (test helper). */
export function parseAdminDocStatus(body: unknown): string | null {
  const doc = body as FirestoreDocument;
  return doc?.fields?.status?.stringValue ?? null;
}
