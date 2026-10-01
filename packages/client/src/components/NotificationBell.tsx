/**
 * Notification bell (hosted deployment, approved admins only).
 *
 * A real feature backed by the session's single pendingAccess listener:
 *   - badge shows the exact number of pending access requests (0 -> no badge);
 *   - the dropdown lists each pending request (avatar, name, email, date,
 *     status) with Approve / Reject actions using the SAME secure
 *     transactions as the Admin Access page;
 *   - "View all" navigates to Admin Access;
 *   - counts update the moment Firestore confirms (the onSnapshot listener
 *     drives the badge — no optimistic faking, no polling).
 */
import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { useSession } from "../auth/SessionContext";
import { approvePendingRequest, rejectPendingRequest } from "../auth/access";
import Avatar from "./Avatar";
import { useDropdownBehavior } from "./dropdown";

export default function NotificationBell() {
  const session = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useDropdownBehavior({ id: "notifications", open, close: useCallback(() => setOpen(false), []), triggerRef });

  const count = session.pendingCount;

  const act = async (uid: string, action: "approve" | "reject") => {
    setBusyUid(uid);
    setError(null);
    try {
      if (action === "approve") {
        await approvePendingRequest(uid, session.user.uid);
      } else {
        await rejectPendingRequest(uid, session.user.uid);
      }
      // The pendingAccess onSnapshot listener updates the badge/list the
      // moment Firestore confirms the transaction.
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={count > 0 ? `Notifications — ${count} pending access request${count === 1 ? "" : "s"}` : "Notifications — no pending requests"}
        aria-haspopup="true"
        aria-expanded={open}
        className="relative rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white"
          >
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Pending access requests"
          className="absolute right-0 z-50 mt-2 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <p className="text-sm font-semibold text-gray-900">Notifications</p>
            {count > 0 && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                {count} pending
              </span>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {count === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-gray-500">No pending access requests.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {session.pending.map((request) => (
                  <li key={request.uid} className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <Avatar
                        uid={request.uid}
                        googlePhotoUrl={request.photoURL}
                        name={request.displayName ?? request.email}
                        size={36}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">
                          {request.displayName ?? "Unknown name"}
                        </p>
                        <p className="truncate text-xs text-gray-500">{request.email ?? "no email"}</p>
                        <p className="text-[11px] text-gray-400">
                          {request.requestedAt ? request.requestedAt.toLocaleString() : "—"}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                        Pending
                      </span>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => act(request.uid, "reject")}
                        disabled={busyUid === request.uid}
                        className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => act(request.uid, "approve")}
                        disabled={busyUid === request.uid}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {busyUid === request.uid ? "Working…" : "Approve"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error && (
            <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          <button
            onClick={() => {
              setOpen(false);
              navigate("/admin-access");
              triggerRef.current?.focus();
            }}
            className="w-full border-t border-gray-100 px-4 py-2.5 text-left text-sm font-medium text-primary-700 hover:bg-primary-50"
          >
            View all — Admin Access
          </button>
        </div>
      )}
    </div>
  );
}
