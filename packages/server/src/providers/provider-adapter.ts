import type { AuthResult, NormalizedModel, NormalizedProviderError, NormalizedQuotaInfo } from "@ntk/shared";

export type AuthTestResult = AuthResult;

export interface GenerationOptions { zeroCostOnly?: boolean; }

export interface NormalizedGenerationResult {
  diagnostics?: import('@ntk/shared').OpenRouterGenerationDiagnostics;
  actualModelId?: string | null;
  providerReportedCost?: number | null;
  ok: boolean;
  response?: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  responseTimeMs: number;
  error?: string;
  quota?: NormalizedQuotaInfo | null;
}

export interface ProviderAdapter {
  providerId: string;
  testAuthentication(): Promise<AuthTestResult>;
  listModels(): Promise<{ models: NormalizedModel[]; error?: string }>;
  testModel(modelId: string, prompt?: string, maxOutputTokens?: number, options?: GenerationOptions): Promise<NormalizedGenerationResult>;
  getQuota?(): Promise<NormalizedQuotaInfo | null>;
  getKeyData?(): Promise<unknown | null>;
  normalizeError(error: unknown): NormalizedProviderError;
}
