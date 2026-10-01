import type { PricingClassification } from './model';

export interface ProviderOnboarding {
  apiKeyUrl: string | null; signupUrl: string | null; docsUrl: string | null; pricingUrl: string | null;
  credentialAvailability: "available" | "account_required" | "billing_required" | "enterprise_or_cloud_setup" | "unknown";
  freeAccessStatus: "free_tier" | "free_mode" | "trial_or_credit_possible" | "paid_only" | "unknown";
  freeAccessNotes: string; verifiedAt: string | null; sourceUrl: string | null;
}

export interface ProviderMetadata {
  onboarding?: ProviderOnboarding;
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  website: string | null;
  docsUrl: string | null;
  category: 'major' | 'open-source' | 'cloud' | 'specialized' | 'custom';
  isOpenAICompatible: boolean;
  defaultBaseUrl: string | null;
  capabilities: string[];
  supportLevel: ProviderSupportLevel;
  supportsFreeModels: boolean;
  supportsQuota: boolean;
  supportsBalance: boolean;
  supportsUsage: boolean;
  enabled: boolean;
}

/** Provider integration support level - must be truthful */
export type ProviderSupportLevel =
  | 'native_adapter'
  | 'openai_compatible_verified'
  | 'requires_configuration'
  | 'catalog_only'
  | 'unverified_openai_compatible';

export interface ProviderTestResult {
  status: string;
  statusLabel: string;
  message: string;
  technicalDetail: string | null;
  responseTimeMs: number | null;
  modelsAccessible: number;
  freeModels: number;
  paidModels: number;
  unknownModels: number;
  quotaRemaining: number | null;
  quotaResetAt: string | null;
  requestsRemaining: number | null;
  dailyLimit: number | null;
  rateLimitHeaders: Record<string, string> | null;
}

/** Normalized provider error with error code */
export interface NormalizedProviderError {
  code: 'auth_failed' | 'rate_limited' | 'quota_exceeded' | 'model_not_found' | 'provider_down' | 'timeout' | 'unknown';
  message: string;
  httpStatus?: number;
  retryable: boolean;
  retryAfterSeconds?: number;
}

/** Normalized quota info from provider headers */
export interface NormalizedQuotaInfo {
  requestsRemaining: number | null;
  requestsLimit: number | null;
  tokensRemaining: number | null;
  tokensLimit: number | null;
  creditsRemaining: number | null;
  currency: string | null;
  requestResetAt: string | null;
  tokenResetAt: string | null;
  retryAfterSeconds: number | null;
  replenishmentMode: 'fixed_reset' | 'rolling_window' | 'continuous' | 'unknown' | 'mixed' | 'provider_defined';
  limitResetCadence: "daily" | "weekly" | "monthly" | null;
  limitResetAt: string | null;
}

export interface ComparisonResult {
  keyId: string;
  providerId: string;
  providerName: string;
  modelId: string;
  modelName: string;
  ok: boolean;
  response?: string;
  responseTimeMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedCost: number | null;
  pricingClassification: PricingClassification;
  error: NormalizedProviderError | string | null;
}

/** Strategy for model selection in compare */
export type ModelPreferenceStrategy = 'free_only' | 'paid_only' | 'provider_default' | 'explicit';

export interface CompareRequest {
  keyIds: string[];
  prompt: string;
  modelPreference: ModelPreferenceStrategy;
  explicitModelId?: string;
}

/** Provider-adaptive pricing unit */
export type PricingUnit = 'per_token' | 'per_million_tokens' | 'per_request' | 'unknown';
