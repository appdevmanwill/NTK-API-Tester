import type { OpenRouterKeyData } from '../types/openrouter-key-data';

/** Strict allowlist at both the provider and persistence boundaries. Unknown
 * fields are discarded, including nested identifiers or credential echoes. */
export function normalizeOpenRouterKeyData(raw: unknown): OpenRouterKeyData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  if (typeof data.is_free_tier !== 'boolean') return null;
  const result: OpenRouterKeyData = { is_free_tier: data.is_free_tier };
  for (const field of ['is_management_key', 'is_provisioning_key', 'include_byok_in_limit'] as const) {
    if (typeof data[field] === 'boolean') result[field] = data[field];
  }
  for (const field of ['limit', 'limit_remaining', 'usage', 'usage_daily', 'usage_weekly', 'usage_monthly',
    'byok_usage', 'byok_usage_daily', 'byok_usage_weekly', 'byok_usage_monthly'] as const) {
    const value = data[field];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) result[field] = value;
    else if (value === null && (field === 'limit' || field === 'limit_remaining')) result[field] = null;
  }
  if (data.limit_reset === null || data.limit_reset === 'daily' || data.limit_reset === 'weekly' || data.limit_reset === 'monthly') result.limit_reset = data.limit_reset;
  if (data.expires_at === null) result.expires_at = null;
  else if (typeof data.expires_at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(data.expires_at) && Number.isFinite(Date.parse(data.expires_at))) result.expires_at = new Date(data.expires_at).toISOString();
  const daily = data.free_model_daily_requests;
  if (daily && typeof daily === 'object') {
    const d = daily as Record<string, unknown>;
    if ([d.limit, d.remaining, d.used].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)) {
      result.free_model_daily_requests = { limit: d.limit as number, remaining: d.remaining as number, used: d.used as number };
    }
  }
  return result;
}
