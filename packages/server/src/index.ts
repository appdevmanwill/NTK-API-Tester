import type { Express } from "express";
import { seedDatabase } from "@ntk/db";
import { createApp, resolveAllowedOrigins } from "./app.js";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

/**
 * Start the production server.
 *
 * The listener binds to 127.0.0.1 by default: this is a personal local
 * application, and binding an unspecified interface (0.0.0.0 / ::) would
 * expose the API — and the stored, decryptable credentials it serves — to the
 * local network. Non-loopback binding requires the explicit NTK_BIND_HOST
 * configuration and prints a warning.
 */
export function startServer(app: Express = createApp(), env: NodeJS.ProcessEnv = process.env) {
  const PORT = Number(env.PORT || 3001);
  const HOST = env.NTK_BIND_HOST || "127.0.0.1";
  const allowedOrigins = resolveAllowedOrigins(env);

  if (!isLoopbackHost(HOST)) {
    console.warn(
      `\x1b[33m[NTK SECURITY WARNING] NTK_BIND_HOST="${HOST}" binds the server beyond loopback.` +
        ` Any caller on that interface can reach this API and trigger use of your stored provider credentials.` +
        ` Loopback binding (127.0.0.1) is the supported default.\x1b[0m`,
    );
  }

  return app.listen(PORT, HOST, () => {
    console.log(`NTK API Tester server bound to http://${HOST}:${PORT} (loopback only: ${isLoopbackHost(HOST)})`);
    console.log(`Allowed browser origins: ${allowedOrigins.join(", ")}`);
  });
}

// Production entrypoint: seed reference data, then bind the listener.
seedDatabase();
startServer();
