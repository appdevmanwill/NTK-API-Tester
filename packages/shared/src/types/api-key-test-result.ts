import type { NormalizedQuotaInfo } from "./provider";
import type { ApiKeyStatus } from "./status";
import type { ModelTestResult } from "./model-test-result";

export interface PersistedFlags {
  providerKeyDataPersisted?: boolean;
  modelsPersisted: boolean;
  testHistoryPersisted: boolean;
  usagePersisted: boolean;
  quotaPersisted: boolean;
}

export interface AuthResult {
  diagnostics?: { httpStatus: number | null; providerErrorCode: string | null; endpoint: string; authenticationMethod: "x-goog-api-key" };
  ok: boolean;
  error?: string;
}

export interface ModelsSummary {
  count: number;
  freeCount: number;
  paidCount: number;
  unknownCount: number;
  error?: string;
}

export interface ChatTestResult {
  ok: boolean;
  response: string;
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  totalTokens: number | undefined;
  responseTimeMs: number;
  error?: string;
  /**
   * True when the generation step was intentionally not attempted because no
   * discovered model uses a protocol the generic tester can drive. A skipped
   * generation is NOT a key failure and must not mark the key invalid.
   */
  skipped?: boolean;
  skipReason?: string;
}

export interface ApiKeyTestResult {
  providerKeyData?: import('./openrouter-key-data').OpenRouterKeyData | null;
  keyId: string;
  providerId: string;
  status: ApiKeyStatus;
  testedAt: string;
  auth: AuthResult;
  models: ModelsSummary;
  modelsTested: ModelTestResult[];
  chat: ChatTestResult | null;
  quota: NormalizedQuotaInfo | null;
  errors: string[];
  persisted: PersistedFlags;
}

export function createEmptyApiKeyTestResult(keyId: string, providerId: string): ApiKeyTestResult {
  return {
    keyId,
    providerId,
    status: "not_tested",
    testedAt: new Date().toISOString(),
    auth: { ok: false },
    models: { count: 0, freeCount: 0, paidCount: 0, unknownCount: 0 },
    modelsTested: [],
    chat: null,
    quota: null,
    errors: [],
    persisted: {
      modelsPersisted: false,
      testHistoryPersisted: false,
      usagePersisted: false,
      quotaPersisted: false,
    },
  };
}
