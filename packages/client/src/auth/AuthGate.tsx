/**
 * Hosted-deployment sign-in gate.
 *
 * The Firebase Hosting bundle is a static shell; all real data lives in the
 * owner's local encrypted SQLite vault. This gate keeps the hosted shell
 * private: only the owner email can complete sign-in (passwordless email
 * link, Spark-compatible), and no provider secret is ever exposed to or
 * through Firebase.
 *
 * Data protection does not depend on this gate: the local backend only speaks
 * to explicitly allowlisted origins over loopback, so no signed-out visitor
 * could read local data even without authentication.
 */
import { useEffect, useState, type ReactNode } from "react";
import {
  isSignInWithEmailLink,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  type Auth,
  type User,
} from "firebase/auth";
import { getFirebaseAuth, OWNER_EMAIL } from "./firebase";
import { LOCAL_API_OVERRIDE_KEY, resolveApiBase } from "../lib/runtime";

type BackendStatus = "checking" | "online" | "offline";

const PENDING_EMAIL_KEY = "ntk-auth-pending-email";

function readPendingEmail(): string | null {
  try {
    return localStorage.getItem(PENDING_EMAIL_KEY);
  } catch {
    return null;
  }
}

function writePendingEmail(email: string | null): void {
  try {
    if (email === null) localStorage.removeItem(PENDING_EMAIL_KEY);
    else localStorage.setItem(PENDING_EMAIL_KEY, email);
  } catch {
    // Storage unavailable — sign-in link handling will ask for the email again.
  }
}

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
  const [checking, setChecking] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backend, setBackend] = useState<BackendStatus>("checking");

  // Complete an email-link sign-in when the user returns from their inbox.
  useEffect(() => {
    if (!isSignInWithEmailLink(auth, window.location.href)) return;
    const pending = readPendingEmail() ?? window.prompt("Confirm your sign-in email") ?? "";
    if (!pending) return;
    signInWithEmailLink(auth, pending, window.location.href)
      .then(() => {
        writePendingEmail(null);
        // Clean the Firebase sign-in parameters out of the address bar.
        window.history.replaceState({}, "", window.location.pathname);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Sign-in link was not valid.");
      });
  }, [auth]);

  useEffect(() => onAuthStateChanged(auth, (next) => {
    setUser(next);
    setChecking(false);
  }), [auth]);

  // Surface the local backend state so the owner can diagnose connectivity
  // (start the local server, Chrome Local Network Access prompt) up front.
  useEffect(() => {
    if (user) return;
    const controller = new AbortController();
    probeBackend(controller.signal).then((online) => setBackend(online ? "online" : "offline"));
    return () => controller.abort();
  }, [user]);

  if (checking) {
    return (
      <div className="min-h-screen grid place-items-center bg-slate-50">
        <p className="text-sm text-slate-500">Checking sign-in…</p>
      </div>
    );
  }

  if (user) return <>{children}</>;

  const sendLink = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (email.trim().toLowerCase() !== OWNER_EMAIL) {
      setError("This deployment is private. Only the owner account may sign in.");
      return;
    }
    setSending(true);
    try {
      await sendSignInLinkToEmail(auth, email, {
        url: window.location.origin + "/",
        handleCodeInApp: true,
      });
      writePendingEmail(email);
      setNotice(`Sign-in link sent to ${email}. Open it in this browser to continue.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not send the sign-in link.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen grid place-items-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-lg p-8 text-center">
        <div className="mx-auto mb-4 h-12 w-12 rounded-xl bg-blue-600 grid place-items-center text-white font-bold text-lg">
          N
        </div>
        <h1 className="text-xl font-semibold text-slate-900">NTK API Tester</h1>
        <p className="mt-1 text-sm text-slate-500">
          Private deployment — sign in to continue
        </p>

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

        <form onSubmit={sendLink} className="mt-5 space-y-3 text-left">
          <label htmlFor="owner-email" className="block text-xs font-medium text-slate-600">
            Owner email
          </label>
          <input
            id="owner-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
          />
          <button
            type="submit"
            disabled={sending || email.trim().length === 0}
            className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {sending ? "Sending…" : "Send sign-in link"}
          </button>
        </form>

        {notice && (
          <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
            {error}
          </p>
        )}

        <p className="mt-6 text-[11px] leading-relaxed text-slate-400">
          Your API keys live in the encrypted local vault on this computer and are
          never sent to the cloud.
        </p>
      </div>
    </div>
  );
}

export { PENDING_EMAIL_KEY, LOCAL_API_OVERRIDE_KEY };
