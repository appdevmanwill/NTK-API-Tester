/**
 * Access-management summary (hosted deployment, approved admins only).
 *
 * Real Firestore numbers from the session's live admins/pendingAccess
 * listeners: Pending Requests, Admins, Super Admins, Approved Users. The
 * Pending card navigates to Admin Access. Counts update the moment
 * approval / rejection / promotion / demotion is confirmed server-side.
 */
import { useNavigate } from "react-router-dom";
import { Clock, ShieldCheck, Crown, Users } from "lucide-react";
import { useOptionalSession } from "../auth/SessionContext";

function Card({
  icon,
  label,
  value,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  subtitle?: string;
  onClick?: () => void;
}) {
  const clickable = Boolean(onClick);
  const cls =
    "flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left transition-colors " +
    (clickable ? "cursor-pointer hover:border-primary-300 hover:bg-primary-50/40" : "");
  const content = (
    <>
      <div className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg bg-gray-50">{icon}</div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        <p className="text-xl font-bold text-gray-900">{value}</p>
        {subtitle && <p className="text-[11px] text-gray-400">{subtitle}</p>}
      </div>
    </>
  );
  return clickable ? (
    <button className={cls} onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  );
}

export default function AccessSummary() {
  const session = useOptionalSession();
  const navigate = useNavigate();
  if (!session) return null;

  return (
    <section aria-labelledby="access-summary-heading" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 id="access-summary-heading" className="text-base font-semibold text-gray-900">
          Access Management
        </h2>
        <button
          onClick={() => navigate("/admin-access")}
          className="text-xs font-medium text-primary-700 hover:underline"
        >
          Manage in Admin Access →
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card
          icon={<Clock className="h-5 w-5 text-amber-600" />}
          label="Pending Requests"
          value={session.pendingCount}
          subtitle={session.pendingCount > 0 ? "Awaiting approval" : "No pending requests"}
          onClick={() => navigate("/admin-access")}
        />
        <Card
          icon={<ShieldCheck className="h-5 w-5 text-primary-600" />}
          label="Admins"
          value={session.adminCount}
          subtitle="Approved administrators"
        />
        <Card
          icon={<Crown className="h-5 w-5 text-purple-600" />}
          label="Super Admins"
          value={session.superAdminCount}
          subtitle="Role managers"
        />
        <Card
          icon={<Users className="h-5 w-5 text-blue-600" />}
          label="Approved Users"
          value={session.approvedTotal}
          subtitle="Total with access"
        />
      </div>
    </section>
  );
}
