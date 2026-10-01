/**
 * Firebase ID-token + approved-admin enforcement for requests arriving from
 * the HOSTED frontend.
 *
 * Threat model: the Firebase Hosting page calls this loopback API across the
 * Private Network Access boundary. Two INDEPENDENT layers protect it:
 *
 *   1. Identity — RS256 verification of the Firebase ID token (issuer,
 *      audience, expiry, subject).
 *   2. Authorization — the caller's own admins/{uid} document is read
 *      through the Firestore REST API WITH the caller's token, so the
 *      production Firestore Security Rules participate in the decision.
 *      Only an approved admin passes; pending/rejected/unknown users get
 *      403 even with a perfectly valid Google identity.
 *
 * Both layers fail closed: any verification infrastructure failure denies
 * access. The frontend AuthGate is a convenience layer only — nothing here
 * depends on it.
 *
 * Activation (default keeps local dev and existing tests untouched):
 *  - requests whose Origin is one of the Firebase Hosting origins are ALWAYS
 *    verified;
 *  - NTK_REQUIRE_FIREBASE_AUTH=true additionally verifies every request
 *    (explicit opt-in for stricter local runs);
 *  - everything else (Vite dev/preview origins, non-browser clients without
 *    an Origin header) is exempt — the app's existing local trust model.
 */
import type { NextFunction, Request, Response } from "express";
import {
  createFirebaseTokenVerifier,
  FirebaseTokenError,
  type FirebaseTokenVerifier,
} from "../services/firebase-token-verifier.js";
import {
  AdminLookupUnavailableError,
  createAdminMembershipChecker,
  type AdminMembershipChecker,
} from "../services/admin-membership.js";

export const HOSTED_BROWSER_ORIGINS: readonly string[] = [
  "https://ntk-api-tester.web.app",
  "https://ntk-api-tester.firebaseapp.com",
];

export interface RequireFirebaseAuthOptions {
  verifier?: FirebaseTokenVerifier;
  adminChecker?: AdminMembershipChecker;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Verified Firebase identity, set by requireFirebaseAuthForHosted. */
      firebaseUid?: string;
    }
  }
}

export function requireFirebaseAuthForHosted(
  env: NodeJS.ProcessEnv,
  options: RequireFirebaseAuthOptions = {},
) {
  const verifier =
    options.verifier ??
    createFirebaseTokenVerifier(env.NTK_FIREBASE_PROJECT_ID ?? "ntk-api-tester");
  const adminChecker =
    options.adminChecker ??
    createAdminMembershipChecker(env.NTK_FIREBASE_PROJECT_ID ?? "ntk-api-tester");
  const requireAll = env.NTK_REQUIRE_FIREBASE_AUTH === "true";

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // CORS preflights carry no credentials by design.
    if (req.method === "OPTIONS") {
      next();
      return;
    }

    const origin = typeof req.headers.origin === "string" ? req.headers.origin : null;
    const fromHostedOrigin = origin !== null && HOSTED_BROWSER_ORIGINS.includes(origin);

    if (!requireAll && !fromHostedOrigin) {
      next();
      return;
    }

    // ---- Layer 1: identity ---------------------------------------------
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      res.status(401).json({ error: "Sign-in required" });
      return;
    }
    const token = header.slice("Bearer ".length);

    let uid: string;
    try {
      const verified = await verifier.verify(token);
      uid = verified.uid;
    } catch (err) {
      if (!(err instanceof FirebaseTokenError)) {
        // Unexpected failure (e.g. cannot reach the JWKS endpoint) — fail
        // closed for hosted-origin traffic.
        res.status(503).json({ error: "Sign-in verification unavailable" });
        return;
      }
      res.status(401).json({ error: "Invalid sign-in session" });
      return;
    }

    // ---- Layer 2: approved-admin authorization --------------------------
    let approved: boolean;
    try {
      approved = await adminChecker.isApprovedAdmin(uid, token);
    } catch (err) {
      if (err instanceof AdminLookupUnavailableError) {
        res.status(503).json({ error: "Administrator verification unavailable" });
        return;
      }
      res.status(503).json({ error: "Administrator verification unavailable" });
      return;
    }
    if (!approved) {
      // Valid Google identity, but no approved admins/{uid} record
      // (pending, rejected, or unknown user).
      res.status(403).json({ error: "Administrator approval required" });
      return;
    }

    req.firebaseUid = uid;
    next();
  };
}
