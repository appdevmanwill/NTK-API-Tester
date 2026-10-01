export type ApiKeyStatus =
  | "not_tested"
  | "operational"
  | "quota_limited"
  | "rate_limited"
  | "invalid_key"
  | "auth_failed"
  | "provider_down"
  | "unknown_error";

export type ModelTestStatus =
  | "untested"
  | "pass"
  | "fail"
  | "rate_limited"
  | "error";

export type QuotaReplenishmentMode =
  | "rolling"
  | "rolling_window"
  | "fixed_reset"
  | "none"
  | "unknown"
  | "mixed"
  | "provider_defined";

export const API_KEY_STATUS_VALUES: ApiKeyStatus[] = [
  "not_tested",
  "operational",
  "quota_limited",
  "rate_limited",
  "invalid_key",
  "auth_failed",
  "provider_down",
  "unknown_error",
];

export const MODEL_TEST_STATUS_VALUES: ModelTestStatus[] = [
  "untested",
  "pass",
  "fail",
  "rate_limited",
  "error",
];

export const QUOTA_REPLENISHMENT_MODE_VALUES: QuotaReplenishmentMode[] = [
  "rolling",
  "rolling_window",
  "fixed_reset",
  "none",
  "unknown",
  "mixed",
  "provider_defined",
];

export function isApiKeyStatus(value: string): value is ApiKeyStatus {
  return API_KEY_STATUS_VALUES.includes(value as ApiKeyStatus);
}

export function isModelTestStatus(value: string): value is ModelTestStatus {
  return MODEL_TEST_STATUS_VALUES.includes(value as ModelTestStatus);
}

export function isQuotaReplenishmentMode(value: string): value is QuotaReplenishmentMode {
  return QUOTA_REPLENISHMENT_MODE_VALUES.includes(value as QuotaReplenishmentMode);
}

export function normalizeApiKeyStatus(value: string): ApiKeyStatus {
  if (isApiKeyStatus(value)) return value;
  const lower = value.toLowerCase();
  if (lower === "valid" || lower === "success") return "operational";
  if (lower === "invalid_key" || lower === "auth_failed") return "auth_failed";
  if (lower === "quota_limited" || lower === "quota_exceeded") return "quota_limited";
  if (lower === "rate_limited") return "rate_limited";
  if (lower === "provider_down") return "provider_down";
  if (lower === "timeout") return "unknown_error";
  return "unknown_error";
}

export function normalizeModelTestStatus(value: string): ModelTestStatus {
  if (isModelTestStatus(value)) return value;
  const lower = value.toLowerCase();
  if (lower === "pass" || lower === "success" || lower === "ok") return "pass";
  if (lower === "fail" || lower === "error") return "fail";
  if (lower === "rate_limited" || lower === "429") return "rate_limited";
  return "error";
}