import type { PricingClassification } from './model';
import type { NormalizedProviderError, NormalizedQuotaInfo } from './provider';

/** Allowlisted response diagnostics; never raw headers or provider bodies. */
export interface OpenRouterGenerationDiagnostics {
  httpStatus: number | null;
  errorCode: NormalizedProviderError['code'];
  retryable: boolean;
  retryAfterSeconds: number | null;
  rateLimitHeaders: Record<string, number>;
  requestResetAt: string | null;
  responseTimeMs: number;
}

/** Result from POST /models/key/:keyId/test/:modelId */
export interface ModelTestResult {
  diagnostics?: OpenRouterGenerationDiagnostics;
  actualModelId?: string | null;
  providerReportedCost?: number | null;
  providerKeyData?: import('./openrouter-key-data').OpenRouterKeyData | null;
  providerKeyDataPersisted?: boolean;
  keyId: string;
  providerId: string;
  modelId: string;
  ok: boolean;
  responsePreview: string | null;
  responseTimeMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedCost: number | null;
  pricingClassification: PricingClassification;
  quota: NormalizedQuotaInfo | null;
  error: NormalizedProviderError | null;
  observedUsagePersisted: boolean;
  testHistoryPersisted: boolean;
}
