/**
 * Admin Access screen (hosted deployment).
 *
 * Shows pending access requests and approved admins, and lets an existing
 * admin approve or reject requests. Lists load on demand (no listeners) to
 * stay quota-friendly on Spark.
 */
import { useCallback, useEffect, useState } from "react";
import {
  listApprovedAdmins,
  listPendingRequests,
  approvePendingRequest,
  rejectPendingRequest,
  type AdminListItem,
  type PendingListItem,
} from "../auth/access";
import { getFirebaseAuth } from "../auth/firebase";

type LoadState = "loading" | "ready" | "error";

export default function AdminAccess() {
  const [pending, setPending] = useState<PendingListItem[]>([]);
  const [admins, setAdmins] = useState<AdminListItem[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);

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

  const currentUid = getFirebaseAuth().currentUser?.uid ?? null;

  const approve = async (uid: string) => {
    if (!currentUid) return;
    setBusyUid(uid);
    try {
      await approvePendingRequest(uid, currentUid);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Approval failed.");
    } finally {
      setBusyUid(null);
    }
  };

  const reject = async (uid: string) => {
    if (!currentUid) return;
    setBusyUid(uid);
    try {
      await rejectPendingRequest(uid, currentUid);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Rejection failed.");
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Admin Access</h1>
        <p className="text-sm text-slate-500 mt-1">
          Approve or reject Google account access requests for this deployment.
        </p>
      </header>

      {error && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      <section aria-labelledby="pending-heading">
        <div className="flex items-center justify-between">
          <h2 id="pending-heading" className="text-lg font-medium text-slate-900">
            Pending Requests ({pending.length})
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
                {request.photoURL ? (
                  <img
                    src={request.photoURL}
                    alt=""
                    className="h-10 w-10 rounded-full border border-slate-200"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="h-10 w-10 rounded-full bg-slate-200 grid place-items-center text-sm font-medium text-slate-600">
                    {(request.displayName ?? request.email ?? "?").slice(0, 1).toUpperCase()}
                  </div>
                )}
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
                  Approve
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

      <section aria-labelledby="admins-heading">
        <h2 id="admins-heading" className="text-lg font-medium text-slate-900">
          Approved Admins ({admins.length})
        </h2>
        <ul className="mt-4 space-y-3">
          {admins.map((admin) => (
            <li
              key={admin.uid}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                {admin.photoURL ? (
                  <img
                    src={admin.photoURL}
                    alt=""
                    className="h-9 w-9 rounded-full border border-slate-200"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="h-9 w-9 rounded-full bg-emerald-100 grid place-items-center text-xs font-medium text-emerald-700">
                    {(admin.displayName ?? admin.email ?? "?").slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {admin.displayName ?? "Unknown name"}
                    {admin.uid === currentUid && (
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
              <span
                className={
                  "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium " +
                  (admin.approvedBy === "bootstrap"
                    ? "bg-amber-50 text-amber-700"
                    : "bg-emerald-50 text-emerald-700")
                }
                title={admin.approvedBy === "bootstrap" ? "Initial admin (first login)" : "Approved by an administrator"}
              >
                {admin.approvedBy === "bootstrap" ? "initial admin" : "admin"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
