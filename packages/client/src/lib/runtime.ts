/**
 * Runtime deployment detection and local-API addressing.
 *
 * The production UI ships as a static Firebase Hosting bundle. On a Firebase
 * Hosting domain it must talk to the owner's local Windows backend over
 * loopback (http://127.0.0.1:3001) — provider credentials never leave the
 * local machine. When the UI runs from the Vite dev server, `vite preview`, or
 * any same-origin build, the relative `/api` base is used (dev proxy /
 * same-origin server). This module is the single place that decides where
 * `/api` requests go.
 */

const FIREBASE_HOSTING_SUFFIXES = [".web.app", ".firebaseapp.com"] as const;

/** Default loopback API base of the local Express backend (includes /api). */
export const LOCAL_API_ROOT = "http://127.0.0.1:3001/api";

/**
 * localStorage key allowing a non-default local backend API base (e.g. a
 * different port). It stores a URL only — never a credential — and can be
 * cleared from Settings.
 */
export const LOCAL_API_OVERRIDE_KEY = "ntk-local-api-base";

/** True when the UI is served from a Firebase Hosting domain. */
export function isHostedDeployment(hostname: string = window.location.hostname): boolean {
  return FIREBASE_HOSTING_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

function readLocalApiOverride(): string | null {
  try {
    return localStorage.getItem(LOCAL_API_OVERRIDE_KEY);
  } catch {
    // Storage unavailable (privacy mode etc.) — fall back to the default root.
    return null;
  }
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Resolve the base URL for all `/api` requests:
 * 1. explicit build-time override (VITE_API_BASE) wins;
 * 2. on Firebase Hosting, the local Windows backend over loopback (the base
 *    INCLUDES the /api prefix — server routes mount under /api);
 * 3. otherwise, same-origin `/api` (Vite proxy in dev, preview server in test).
 */
export function resolveApiBase(hostname: string = window.location.hostname): string {
  const configured = import.meta.env.VITE_API_BASE;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return stripTrailingSlashes(configured.trim());
  }
  if (isHostedDeployment(hostname)) {
    const override = readLocalApiOverride();
    if (override && override.trim().length > 0) {
      return stripTrailingSlashes(override.trim());
    }
    return LOCAL_API_ROOT;
  }
  return "/api";
}

/**
 * Bearer-token provider for API requests. In hosted mode the AuthGate
 * registers a provider that returns the current Firebase ID token (fresh via
 * getIdToken, which caches internally); the local backend verifies it.
 * Local dev mode registers nothing and sends no Authorization header.
 */
type ApiTokenProvider = () => Promise<string | null>;

let apiTokenProvider: ApiTokenProvider | null = null;

export function setApiTokenProvider(provider: ApiTokenProvider | null): void {
  apiTokenProvider = provider;
}

export async function getApiToken(): Promise<string | null> {
  if (!apiTokenProvider) return null;
  try {
    return await apiTokenProvider();
  } catch {
    // Signed out or token unavailable — the request proceeds unauthenticated
    // and the backend's verifier rejects it if it was required.
    return null;
  }
}
