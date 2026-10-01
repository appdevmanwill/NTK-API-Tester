/**
 * Firebase ID-token enforcement for requests arriving from the HOSTED
 * frontend.
 *
 * Threat model: the Firebase Hosting page calls this loopback API across the
 * Private Network Access boundary. Origin allowlisting (CORS) already blocks
 * other websites — this layer additionally rejects hosted-origin requests
 * that do not carry a valid Firebase ID token Bearer credential, so the
 * authenticated frontend cannot be bypassed by, e.g., a hostile page that
 * somehow passes CORS or a token-less script on the machine.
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

export const HOSTED_BROWSER_ORIGINS: readonly string[] = [
  "https://ntk-api-tester.web.app",
  "https://ntk-api-tester.firebaseapp.com",
];

export interface RequireFirebaseAuthOptions {
  verifier?: FirebaseTokenVerifier;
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

    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      res.status(401).json({ error: "Sign-in required" });
      return;
    }

    try {
      const verified = await verifier.verify(header.slice("Bearer ".length));
      req.firebaseUid = verified.uid;
      next();
    } catch (err) {
      if (!(err instanceof FirebaseTokenError)) {
        // Unexpected failure (e.g. cannot reach the JWKS endpoint) — fail
        // closed for hosted-origin traffic.
        res.status(503).json({ error: "Sign-in verification unavailable" });
        return;
      }
      res.status(401).json({ error: "Invalid sign-in session" });
    }
  };
}
