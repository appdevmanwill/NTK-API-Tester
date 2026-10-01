import express from "express";
import cors from "cors";
import { requireFirebaseAuthForHosted } from "./middleware/require-firebase-auth.js";
import { keysRouter } from "./routes/keys.js";
import { providersRouter } from "./routes/providers.js";
import { modelsRouter } from "./routes/models.js";
import { testsRouter } from "./routes/tests.js";
import { compareRouter } from "./routes/compare.js";
import { usageRouter } from "./routes/usage.js";
import { projectsRouter } from "./routes/projects.js";
import { settingsRouter } from "./routes/settings.js";
import { historyRouter } from "./routes/history.js";

/**
 * Browser origins the API answers with CORS permission.
 *
 * The Vite dev server (5173), `vite preview` (4173), and the owner's private
 * Firebase Hosting deployment are the supported UI hosts for this personal
 * local application. Extend via NTK_ALLOWED_ORIGINS (comma-separated); there
 * is no wildcard — an unapproved browser origin receives no CORS permission
 * (403).
 */
export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  // Private Firebase Hosting deployment (hosted UI -> local backend bridge).
  "https://ntk-api-tester.web.app",
  "https://ntk-api-tester.firebaseapp.com",
];

/** Error used to fail CORS middleware for origins outside the allowlist. */
export class OriginNotAllowedError extends Error {
  constructor(origin: string) {
    super(`Origin not allowed: ${origin}`);
    this.name = "OriginNotAllowedError";
  }
}

export function resolveAllowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const extra = (env.NTK_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o !== "*");
  return [...DEFAULT_ALLOWED_ORIGINS, ...extra];
}

/**
 * Build the Express application without opening a listener. Route behavior is
 * identical to the production server; tests use this to inspect middleware
 * (CORS, error handling) directly.
 */
export interface CreateAppOptions {
  /** Injectable verifier so tests can sign tokens with local test keys. */
  firebaseVerifier?: import("./services/firebase-token-verifier.js").FirebaseTokenVerifier;
  /** Injectable admin-membership checker for tests. */
  adminChecker?: import("./services/admin-membership.js").AdminMembershipChecker;
}

export function createApp(env: NodeJS.ProcessEnv = process.env, options: CreateAppOptions = {}): express.Express {
  const app = express();
  const allowedOrigins = resolveAllowedOrigins(env);

  // Private Network Access (Chrome): a public HTTPS origin (the Firebase
  // Hosting UI) may only reach this loopback server if the server explicitly
  // opts in on the preflight. Opt in ONLY for origins already on the strict
  // allowlist — the header is never sent to unapproved origins.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      allowedOrigins.includes(origin) &&
      req.headers["access-control-request-private-network"] === "true"
    ) {
      res.setHeader("Access-Control-Allow-Private-Network", "true");
    }
    next();
  });

  app.use(
    cors({
      origin(origin, callback) {
        // No Origin header = same-origin or non-browser client (curl, tests).
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new OriginNotAllowedError(origin));
      },
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );
  // Firebase ID-token + approved-admin verification for hosted-origin
  // traffic (no-op for local dev/preview origins and non-browser clients —
  // see middleware docs).
  app.use(requireFirebaseAuthForHosted(env, {
    verifier: options.firebaseVerifier,
    adminChecker: options.adminChecker,
  }));

  app.use(express.json({ limit: "10mb" }));

  // Mount routes
  app.use("/api/keys", keysRouter);
  app.use("/api/providers", providersRouter);
  app.use("/api/models", modelsRouter);
  app.use("/api/tests", testsRouter);
  app.use("/api/compare", compareRouter);
  app.use("/api/usage", usageRouter);
  app.use("/api/projects", projectsRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/history", historyRouter);

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // CORS rejections are a client problem, not a server fault: 403, and never
  // an Access-Control-Allow-Origin header.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof OriginNotAllowedError || err?.message === "Not allowed by CORS") {
      res.status(403).json({ error: "Origin not allowed" });
      return;
    }
    console.error("Unhandled error:", err?.message);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
