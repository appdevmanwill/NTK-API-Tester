export const STATUS_LABELS: Record<string, string> = {
  operational: 'Operational',
  quota_limited: 'Quota Reached',
  rate_limited: 'Rate Limited',
  invalid_key: 'Invalid Key',
  auth_failed: 'Authentication Failed',
  provider_down: 'Provider Unavailable',
  unknown_error: 'Unknown Error',
  not_tested: 'Not Tested',
};

export const STATUS_COLORS: Record<string, string> = {
  operational: 'text-emerald-400',
  quota_limited: 'text-amber-400',
  rate_limited: 'text-orange-400',
  invalid_key: 'text-red-400',
  auth_failed: 'text-red-400',
  provider_down: 'text-red-500',
  unknown_error: 'text-slate-400',
  not_tested: 'text-slate-500',
};

export function getStatusLabel(code: string): string {
  return STATUS_LABELS[code] ?? code;
}

export function getStatusColor(code: string): string {
  return STATUS_COLORS[code] ?? 'text-slate-400';
}

export function formatTimeAgo(dateStr: string | null): string {
  if (!dateStr) return 'Never';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  return `${diffDay}d ago`;
}

export function formatMaskedKey(key: string): string {
  if (key.length <= 7) return key;
  const start = key.slice(0, 3);
  const end = key.slice(-4);
  const masked = '\u2022'.repeat(key.length - 7);
  return `${start}${masked}${end}`;
}
