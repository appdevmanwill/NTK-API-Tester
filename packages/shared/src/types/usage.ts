/** Source of usage data */
export type UsageSource = 'ntk_tester_observed' | 'provider_reported';

export interface UsageRecord {
  actualModelId?: string | null;
  providerReportedCost?: number | null;
  id: string;
  apiKeyId: string;
  projectId: string | null;
  providerId: string;
  modelId: string;
  pricingClassification: 'free' | 'paid' | 'unknown';
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number | null;
  responseTimeMs: number;
  status: string;
  errorMessage: string | null;
  timestamp: string;
  source: UsageSource;
}

export interface UsageStats {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  avgResponseTimeMs: number;
  byProvider: Record<string, { requests: number; tokens: number }>;
}
