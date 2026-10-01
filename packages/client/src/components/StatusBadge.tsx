interface StatusBadgeProps {
  status: string;
  label?: string;
  size?: "sm" | "md";
}

const STATUS_STYLES: Record<string, string> = {
  operational: "bg-green-100 text-green-800",
  quota_limited: "bg-yellow-100 text-yellow-800",
  rate_limited: "bg-orange-100 text-orange-800",
  invalid_key: "bg-red-100 text-red-800",
  auth_failed: "bg-red-100 text-red-800",
  provider_down: "bg-gray-100 text-gray-800",
  not_tested: "bg-gray-100 text-gray-500",
  unknown_error: "bg-red-100 text-red-700",
};

const STATUS_DOTS: Record<string, string> = {
  operational: "bg-green-500",
  quota_limited: "bg-yellow-500",
  rate_limited: "bg-orange-500",
  invalid_key: "bg-red-500",
  auth_failed: "bg-red-500",
  provider_down: "bg-gray-400",
  not_tested: "bg-gray-400",
  unknown_error: "bg-red-400",
};

const STATUS_LABELS: Record<string, string> = {
  operational: "Operational",
  quota_limited: "Quota Reached",
  rate_limited: "Rate Limited",
  invalid_key: "Invalid Key",
  auth_failed: "Auth Failed",
  provider_down: "Provider Down",
  not_tested: "Not Tested",
  unknown_error: "Error",
};

export default function StatusBadge({ status, label, size = "sm" }: StatusBadgeProps) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.unknown_error;
  const dot = STATUS_DOTS[status] || STATUS_DOTS.unknown_error;
  const displayLabel = label || STATUS_LABELS[status] || status;

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${style}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {displayLabel}
    </span>
  );
}
