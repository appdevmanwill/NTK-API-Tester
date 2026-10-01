/** Sanitized provider-reported metadata. Deliberately excludes token-like labels,
 * user/organization/workspace identifiers and the deprecated rate_limit object.
 * Optional fields mean not exposed; null means explicitly reported as null. */
export interface OpenRouterKeyData {
  is_free_tier: boolean;
  is_management_key?: boolean;
  is_provisioning_key?: boolean;
  include_byok_in_limit?: boolean;
  limit?: number | null;
  limit_remaining?: number | null;
  limit_reset?: 'daily' | 'weekly' | 'monthly' | null;
  usage?: number;
  usage_daily?: number;
  usage_weekly?: number;
  usage_monthly?: number;
  byok_usage?: number;
  byok_usage_daily?: number;
  byok_usage_weekly?: number;
  byok_usage_monthly?: number;
  expires_at?: string | null;
  free_model_daily_requests?: { limit: number; remaining: number; used: number };
}
