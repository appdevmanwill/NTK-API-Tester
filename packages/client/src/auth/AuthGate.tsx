/**
 * Hosted-deployment Google sign-in gate and authorization screen.
 *
 * Google is the ONLY sign-in method (no passwords, no registration form).
 * After authentication the Firestore access-control layer decides the screen:
 *   admin   -> the main application (children)
 *   pending -> "Access request submitted" waiting screen
 *   rejected-> locked "not approved" screen
 *
 * First-user bootstrap is atomic (Firestore transaction + security rules):
 * exactly one Google account can become the INITIAL ADMIN. Later users are
 * pending until an existing admin approves them.
 *
 * Data protection does not depend on this gate alone: the local backend only
 * speaks to explicitly allowlisted origins over loopback and verifies Firebase
 * ID tokens, so no signed-out visitor could read local data.
 */
import { useEffect, useState, type ReactNode } from "react";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from "firebase/auth";
import { getFirebaseAuth } from "./firebase";
import { establishAccess, resolveAccessRoleForUser, type AccessRole } from "./access";
import { resolveApiBase, setApiTokenProvider } from "../lib/runtime";

type GateStatus = "checking" | "signed-out" | "authorizing" | AccessRole;
type BackendStatus = "checking" | "online" | "offline";

/** Quick probe of the local backend, shown as guidance on the sign-in card. */
async function probeBackend(signal: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(`${resolveApiBase()}/health`, { signal });
    return res.ok;
  } catch {
    return false;
  }
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const [auth] = useState<Auth>(() => getFirebaseAuth());
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<GateStatus>("checking");
  const [error, setError] = useState<string | null>(null);
  const [backend, setBackend] = useState<BackendStatus>("checking");

  useEffect(
    () =>
      onAuthStateChanged(auth, (next) => {
        setUser(next);
        // Attach (or detach) the API bearer-token provider.
        setApiTokenProvider(next ? async () => next.getIdToken() : null);
        if (!next) {
          setStatus("signed-out");
          return;
        }
        setStatus("authorizing");
        // On refresh this only reads existing records (no writes); after a
        // fresh sign-in establishAccess performs the bootstrap-or-request flow.
        resolveAccessRoleForUser(next.uid)
          .then((role) => {
            if (role === "unsubmitted") return establishAccess(next);
            return role;
          })
          .then(setStatus)
          .catch((err: unknown) => {
            setError(err instanceof Error ? err.message : "Authorization check failed.");
            setStatus("signed-out");
          });
      }),
    [auth],
  );

  useEffect(() => {
    const controller = new AbortController();
    probeBackend(controller.signal).then((online) => setBackend(online ? "online" : "offline"));
    return () => controller.abort();
  }, [status === "signed-out"]);

  const signIn = async () => {
    setError(null);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err: unknown) {
      const code = (err as { code?: string }).code ?? "";
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        setError(err instanceof Error ? err.message : "Google sign-in failed.");
      }
    }
  };

  const signOut = async () => {
    setApiTokenProvider(null);
    await firebaseSignOut(auth);
  };

  if (status === "checking" || status === "authorizing") {
    return (
      <Shell>
        <p className="text-sm text-slate-500">
          {status === "checking" ? "Checking sign-in…" : "Verifying access…"}
        </p>
      </Shell>
    );
  }

  if (status === "admin") return <>{children}</>;

  if (status === "pending" || status === "rejected") {
    return (
      <Shell>
        <div className="mx-auto mb-4 h-12 w-12 rounded-xl grid place-items-center text-white font-bold text-lg bg-blue-600">
          N
        </div>
        <h1 className="text-xl font-semibold text-slate-900">NTK API Tester</h1>
        {status === "pending" ? (
          <>
            <p className="mt-3 text-sm text-slate-600">
              Access request submitted.
              <br />
              An administrator must approve your account before you can use NTK API Tester.
            </p>
            <p className="mt-2 text-xs text-slate-400">
              This screen updates automatically after approval — sign out and sign back in, or
              refresh, once an administrator has approved you.
            </p>
          </>
        ) : (
          <p className="mt-3 text-sm text-slate-600">Your access request has not been approved.</p>
        )}
        {error && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
            {error}
          </p>
        )}
        <button
          onClick={signOut}
          className="mt-6 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Sign out
        </button>
      </Shell>
    );
  }

  // signed-out
  return (
    <Shell>
      <div className="mx-auto mb-4 h-12 w-12 rounded-xl bg-blue-600 grid place-items-center text-white font-bold text-lg">
        N
      </div>
      <h1 className="text-xl font-semibold text-slate-900">NTK API Tester</h1>
      <p className="mt-1 text-sm text-slate-500">Private deployment — authorized access only</p>

      <div
        className={
          "mt-4 rounded-lg px-3 py-2 text-xs " +
          (backend === "online"
            ? "bg-emerald-50 text-emerald-700"
            : backend === "offline"
              ? "bg-amber-50 text-amber-700"
              : "bg-slate-50 text-slate-500")
        }
        role="status"
      >
        {backend === "online"
          ? "Local backend: online"
          : backend === "offline"
            ? "Local backend: offline — start NTK API Tester on this computer"
            : "Checking local backend…"}
      </div>

      <button
        onClick={signIn}
        className="mt-5 flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.3 17.7 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-2.8-.4-4.1H24v8.4h12.6c-.6 3-2.4 5.5-5 7.2l7.6 5.9c4.5-4.1 6.9-10.2 6.9-17.4z" />
          <path fill="#FBBC05" d="M10.4 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.8-6.1z" />
          <path fill="#34A853" d="M24 48c6.2 0 11.5-2 15.3-5.6l-7.6-5.9c-2.1 1.4-4.8 2.3-7.7 2.3-6.3 0-11.7-3.8-13.6-9.1l-7.8 6.1C6.5 42.6 14.6 48 24 48z" />
        </svg>
        Continue with Google
      </button>

      {error && (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
          {error}
        </p>
      )}

      <p className="mt-6 text-[11px] leading-relaxed text-slate-400">
        The first account to sign in becomes the initial administrator. Later
        accounts require administrator approval. Your API keys live in the
        encrypted local vault on this computer and are never sent to the cloud.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen grid place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-lg p-8 text-center">{children}</div>
    </div>
  );
}
