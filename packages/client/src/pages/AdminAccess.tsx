/**
 * Admin Access screen (hosted deployment).
 *
 * Organized into PENDING REQUESTS, ADMINS, and SUPER ADMINS.
 *
 *   - every approved admin may approve / reject pending requests;
 *   - only a Super Admin sees Promote / Demote controls (the Firestore rules
 *     independently reject role writes by plain admins);
 *   - the initial bootstrap Super Admin is labeled "Initial Super Admin" and
 *     can never be demoted (UI hides the control; rules block the write);
 *   - nobody can demote themselves (no self-demotion controls);
 *   - a Super Admin visit transparently materializes legacy role fields
 *     (idempotent production migration — the read path already resolves
 *     legacy records correctly, so nothing depends on it).
 *
 * Lists reflect the session's live Firestore listeners (updated the moment
 * an approval/promotion/demotion is confirmed server-side).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../auth/SessionContext";
import {
  approvePendingRequest,
  listApprovedAdmins,
  listPendingRequests,
  materializeAdminRoles,
  promoteToSuperAdmin,
  rejectPendingRequest,
  demoteToAdmin,
  type AdminListItem,
  type PendingListItem,
} from "../auth/access";
import Avatar from "../components/Avatar";
import ConfirmDialog from "../components/ConfirmDialog";

type LoadState = "loading" | "ready" | "error";

type RoleAction =
  | { kind: "promote"; admin: AdminListItem }
  | { kind: "demote"; admin: AdminListItem };

export default function AdminAccess() {
  const session = useSession();
  const [pending, setPending] = useState<PendingListItem[]>([]);
  const [admins, setAdmins] = useState<AdminListItem[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [roleAction, setRoleAction] = useState<RoleAction | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);
  const migrationStarted = useRef(false);

  const load = useCallback(async () => {
    setState("loading");
    setError(null);
    try {
      const [pendingList, adminList] = await Promise.all([listPendingRequests(), listApprovedAdmins()]);
      setPending(pendingList);
      setAdmins(adminList);
      setState("ready");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load access data.");
      setState("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // One-time idempotent migration: persist explicit roles onto legacy
  // records. Safe to re-run; skipped entirely for plain admins.
  useEffect(() => {
    if (!session.isSuperAdmin || migrationStarted.current) return;
    migrationStarted.current = true;
    materializeAdminRoles(session.user.uid)
      .then((migrated) => {
        if (migrated > 0) void load();
      })
      .catch(() => {
        /* non-fatal — reads resolve legacy records anyway */
      });
  }, [session.isSuperAdmin, session.user.uid, load]);

  const approve = async (uid: string) => {
    if (!session.user) return;
    setBusyUid(uid);
    try {
      await approvePendingRequest(uid, session.user.uid);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Approval failed.");
    } finally {
      setBusyUid(null);
    }
  };

  const reject = async (uid: string) => {
    if (!session.user) return;
    setBusyUid(uid);
    try {
      await rejectPendingRequest(uid, session.user.uid);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Rejection failed.");
    } finally {
      setBusyUid(null);
    }
  };

  const runRoleAction = async () => {
    if (!roleAction) return;
    setRoleBusy(true);
    setError(null);
    try {
      if (roleAction.kind === "promote") {
        await promoteToSuperAdmin(roleAction.admin.uid, session.user.uid);
      } else {
        await demoteToAdmin(roleAction.admin.uid, session.user.uid);
      }
      setRoleAction(null);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Role change failed.");
    } finally {
      setRoleBusy(false);
    }
  };

  const plainAdmins = admins.filter((a) => a.resolvedRole === "admin");
  const superAdmins = admins.filter((a) => a.resolvedRole === "super_admin");
  // Live counts (from the session listener) keep headings current between
  // on-demand reloads.
  const pendingCount = session.pendingCount || pending.length;

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Admin Access</h1>
        <p className="text-sm text-slate-500 mt-1">
          Approve or reject Google account access requests, and manage administrator roles.
        </p>
      </header>

      {error && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {/* ---- PENDING REQUESTS ---- */}
      <section aria-labelledby="pending-heading">
        <div className="flex items-center justify-between">
          <h2 id="pending-heading" className="text-lg font-medium text-slate-900">
            Pending Requests ({state === "ready" ? pendingCount : "…"})
          </h2>
          <button
            onClick={load}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Refresh
          </button>
        </div>

        {state === "loading" && <p className="mt-4 text-sm text-slate-500">Loading…</p>}

        {state === "ready" && pending.length === 0 && (
          <p className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
            No pending requests.
          </p>
        )}

        <ul className="mt-4 space-y-3">
          {pending.map((request) => (
            <li
              key={request.uid}
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  uid={request.uid}
                  googlePhotoUrl={request.photoURL}
                  name={request.displayName ?? request.email}
                  size={40}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {request.displayName ?? "Unknown name"}
                  </p>
                  <p className="truncate text-xs text-slate-500">{request.email ?? "no email"}</p>
                  <p className="text-[11px] text-slate-400">
                    Requested: {request.requestedAtDate ? request.requestedAtDate.toLocaleString() : "—"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() => approve(request.uid)}
                  disabled={busyUid === request.uid}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyUid === request.uid ? "Working…" : "Approve"}
                </button>
                <button
                  onClick={() => reject(request.uid)}
                  disabled={busyUid === request.uid}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* ---- ADMINS ---- */}
      <section aria-labelledby="admins-heading">
        <h2 id="admins-heading" className="text-lg font-medium text-slate-900">
          Admins ({state === "ready" ? plainAdmins.length : "…"})
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Approved administrators. A Super Admin can promote an Admin to Super Admin.
        </p>
        <ul className="mt-4 space-y-3">
          {plainAdmins.map((admin) => (
            <li
              key={admin.uid}
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  uid={admin.uid}
                  googlePhotoUrl={admin.photoURL}
                  name={admin.displayName ?? admin.email}
                  size={36}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {admin.displayName ?? "Unknown name"}
                    {admin.uid === session.user.uid && (
                      <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                        you
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-slate-500">{admin.email ?? "no email"}</p>
                  <p className="text-[11px] text-slate-400">
                    Approved: {admin.approvedAtDate ? admin.approvedAtDate.toLocaleString() : "—"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                  Role: Admin
                </span>
                {session.isSuperAdmin && admin.uid !== session.user.uid && (
                  <button
                    onClick={() => setRoleAction({ kind: "promote", admin })}
                    className="rounded-lg border border-primary-300 bg-primary-50 px-3 py-1.5 text-xs font-medium text-primary-700 hover:bg-primary-100"
                  >
                    Promote to Super Admin
                  </button>
                )}
              </div>
            </li>
          ))}
          {state === "ready" && plainAdmins.length === 0 && (
            <li className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">No plain admins.</li>
          )}
        </ul>
      </section>

      {/* ---- SUPER ADMINS ---- */}
      <section aria-labelledby="super-admins-heading">
        <h2 id="super-admins-heading" className="text-lg font-medium text-slate-900">
          Super Admins ({state === "ready" ? superAdmins.length : "…"})
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Super Admins approve access requests and manage administrator roles.
        </p>
        <ul className="mt-4 space-y-3">
          {superAdmins.map((admin) => {
            const isInitial = admin.isInitialSuperAdmin;
            const demotable =
              session.isSuperAdmin && !isInitial && admin.uid !== session.user.uid;
            return (
              <li
                key={admin.uid}
                className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar
                    uid={admin.uid}
                    googlePhotoUrl={admin.photoURL}
                    name={admin.displayName ?? admin.email}
                    size={36}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {admin.displayName ?? "Unknown name"}
                      {admin.uid === session.user.uid && (
                        <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                          you
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-slate-500">{admin.email ?? "no email"}</p>
                    <p className="text-[11px] text-slate-400">
                      Approved: {admin.approvedAtDate ? admin.approvedAtDate.toLocaleString() : "—"}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={
                      "rounded-full px-2.5 py-1 text-[11px] font-medium " +
                      (isInitial ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700")
                    }
                    title={isInitial ? "First login — permanently protected" : "Approved administrator with role management"}
                  >
                    {isInitial ? "Role: Initial Super Admin" : "Role: Super Admin"}
                  </span>
                  {demotable && (
                    <button
                      onClick={() => setRoleAction({ kind: "demote", admin })}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                    >
                      Demote to Admin
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <ConfirmDialog
        open={roleAction !== null}
        busy={roleBusy}
        danger={roleAction?.kind === "demote"}
        title={roleAction?.kind === "promote" ? "Promote to Super Admin" : "Demote to Admin"}
        message={
          roleAction?.kind === "promote"
            ? `Promote ${roleAction.admin.displayName ?? roleAction.admin.email ?? "this admin"} to Super Admin?\n\nSuper Admins can manage administrator roles and access approvals.`
            : `Demote ${roleAction?.admin.displayName ?? roleAction?.admin.email ?? "this Super Admin"} to Admin?\n\nThey will keep full access to NTK API Tester but will no longer manage roles or see promotion controls.`
        }
        confirmLabel={roleAction?.kind === "promote" ? "Promote" : "Demote"}
        onCancel={() => setRoleAction(null)}
        onConfirm={runRoleAction}
      />
    </div>
  );
}
