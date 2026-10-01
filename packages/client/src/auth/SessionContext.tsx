/**
 * Session context for the HOSTED (authenticated) deployment.
 *
 * Mounted by AuthGate once a user is authorized (admin or super_admin).
 * Owns exactly three carefully scoped Firestore listeners for the whole app
 * (trivial for Spark quotas on this private deployment) and cleans them up
 * on unmount — which happens automatically at sign-out because the gate
 * unmounts its children:
 *
 *   1. pendingAccess collection  -> notification badge + dropdown + dashboard
 *   2. admins collection         -> dashboard role counts + admin surfaces
 *   3. profiles/{uid} (own doc)  -> live custom avatar / display name
 *
 * Local dev mode (no AuthGate) has no SessionProvider; consumers must treat
 * the context as optional (useOptionalSession) and degrade gracefully.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { onSnapshot, collection, Timestamp, type Firestore } from "firebase/firestore";
import { getFirestore } from "firebase/firestore";
import { signOut as firebaseSignOut, type User } from "firebase/auth";
import { getFirebaseApp, getFirebaseAuth } from "./firebase";
import { setApiTokenProvider } from "../lib/runtime";
import type { AdminRole, AppProfile } from "./accessCore";
import { subscribeToProfile } from "./profiles";

export interface PendingRequest {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  requestedAt: Date | null;
}

export interface AdminSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  role: AdminRole;
  approvedAt: Date | null;
}

export interface SessionValue {
  user: User;
  role: AdminRole;
  isSuperAdmin: boolean;
  initialAdminUid: string | null;
  isInitialSuperAdmin: boolean;
  /** Google email (read-only everywhere). */
  email: string | null;
  /** Effective display name: profile override > Google display name. */
  displayName: string | null;
  /** Google profile photo (custom avatar resolved separately by Avatar). */
  photoURL: string | null;
  profile: AppProfile | null;
  pending: PendingRequest[];
  pendingCount: number;
  admins: AdminSummary[];
  adminCount: number;
  superAdminCount: number;
  approvedTotal: number;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function toDate(value: unknown): Date | null {
  return value instanceof Timestamp ? value.toDate() : null;
}

function resolveRoleFromAdminDoc(data: Record<string, unknown> | undefined, initialAdminUid: string | null): AdminRole {
  const role = data?.role;
  if (role === "super_admin" || role === "admin") return role;
  const uid = data?.uid;
  if (typeof uid === "string" && initialAdminUid !== null && uid === initialAdminUid) return "super_admin";
  return "admin";
}

export function SessionProvider({
  user,
  role,
  initialAdminUid,
  children,
}: {
  user: User;
  role: AdminRole;
  initialAdminUid: string | null;
  children: ReactNode;
}) {
  const [pending, setPending] = useState<PendingRequest[]>([]);
  const [admins, setAdmins] = useState<AdminSummary[]>([]);
  const [profile, setProfile] = useState<AppProfile | null>(null);

  useEffect(() => {
    const database: Firestore = getFirestore(getFirebaseApp());
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        collection(database, "pendingAccess"),
        (snap) => {
          setPending(
            snap.docs
              .map((d) => {
                const data = d.data() as Record<string, unknown>;
                return {
                  uid: String(data.uid ?? d.id),
                  email: (data.email as string | null) ?? null,
                  displayName: (data.displayName as string | null) ?? null,
                  photoURL: (data.photoURL as string | null) ?? null,
                  requestedAt: toDate(data.createdAt),
                };
              })
              .sort((a, b) => (b.requestedAt?.getTime() ?? 0) - (a.requestedAt?.getTime() ?? 0)),
          );
        },
        // Rules deny non-admins; an authorized session should always pass.
        (error) => console.error("pendingAccess listener failed:", error?.code ?? error),
      ),
    );

    unsubs.push(
      onSnapshot(
        collection(database, "admins"),
        (snap) => {
          setAdmins(
            snap.docs.map((d) => {
              const data = d.data() as Record<string, unknown>;
              return {
                uid: String(data.uid ?? d.id),
                email: (data.email as string | null) ?? null,
                displayName: (data.displayName as string | null) ?? null,
                photoURL: (data.photoURL as string | null) ?? null,
                role: resolveRoleFromAdminDoc(data, initialAdminUid),
                approvedAt: toDate(data.approvedAt ?? data.createdAt),
              };
            }),
          );
        },
        (error) => console.error("admins listener failed:", error?.code ?? error),
      ),
    );

    unsubs.push(subscribeToProfile(user.uid, setProfile, (error) => console.error("profile listener failed:", error)));

    return () => unsubs.forEach((unsub) => unsub());
    // initialAdminUid is stable for the signed-in session; user.uid likewise.
  }, [user.uid, initialAdminUid]);

  const signOut = useCallback(async () => {
    setApiTokenProvider(null);
    await firebaseSignOut(getFirebaseAuth());
  }, []);

  const value = useMemo<SessionValue>(() => {
    const superAdminCount = admins.filter((a) => a.role === "super_admin").length;
    const effectiveName = profile?.displayNameOverride ?? user.displayName ?? null;
    return {
      user,
      role,
      isSuperAdmin: role === "super_admin",
      initialAdminUid,
      isInitialSuperAdmin: initialAdminUid !== null && user.uid === initialAdminUid,
      email: user.email,
      displayName: effectiveName,
      photoURL: user.photoURL,
      profile,
      pending,
      pendingCount: pending.length,
      admins,
      adminCount: admins.filter((a) => a.role === "admin").length,
      superAdminCount,
      approvedTotal: admins.length,
      signOut,
    };
  }, [user, role, initialAdminUid, pending, admins, profile, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Session accessor for components rendered inside the authorized gate. */
export function useSession(): SessionValue {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}

/**
 * Optional accessor for shared components that also render in local dev
 * mode (no gate, no session): they degrade instead of throwing.
 */
export function useOptionalSession(): SessionValue | null {
  return useContext(SessionContext);
}
