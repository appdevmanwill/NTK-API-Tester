import type {
  ApiKeyRecord,
  ApiKeyTestResult,
  ApiTestMode,
  AppSettings,
  ComparisonResult,
  CompareRequest,
  ModelRefreshResponse,
  ModelTestResult,
  PricingClassification,
  Project,
  ProviderMetadata,
  ProviderValidationReport,
  TestHistoryEntry,
  TestStats,
  UsageStats,
} from "@ntk/shared";

import { getApiToken, resolveApiBase } from "./runtime";

/** Base URL for every API request — see resolveApiBase() for the rules. */
const API_BASE = resolveApiBase();

/** Provider row as served by GET /api/providers (registry + saved key count). */
export type ProviderListItem = ProviderMetadata & { savedKeys: number };

/** Provider detail row as served by GET /api/providers/:id. */
export type ProviderDetail = ProviderListItem & {
  keys: Array<{
    id: string;
    friendlyName: string;
    status: string;
    lastTestedAt: string | null;
    lastSuccessfulTestAt: string | null;
  }>;
};

/** Persisted provider model row as served by GET /api/models/key/:keyId. */
export interface ProviderModelDto {
  id: string;
  providerId: string;
  apiKeyId: string | null;
  modelId: string;
  modelName: string;
  pricingClassification: PricingClassification;
  isFree: number;
  inputPrice: number | null;
  outputPrice: number | null;
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
  contextLength: number | null;
  maxOutputTokens: number | null;
  supportsText: boolean | null;
  supportsVision: boolean | null;
  supportsAudioInput: boolean | null;
  supportsAudioOutput: boolean | null;
  supportsTools: boolean | null;
  supportsEmbeddings: boolean | null;
  supportsImageGeneration: boolean | null;
  supportsStructuredOutput: boolean | null;
  endpointProtocol: string | null;
  available: number;
  lastCheckedAt: string | null;
  accessClassification: string | null;
  availabilitySource: string | null;
}

/** Usage chart point as served by GET /api/usage/chart. */
export interface UsageChartPoint {
  date: string;
  requests: number;
  tokens: number;
  avgResponseTimeMs: number;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await getApiToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Request failed");
  }
  return res.json();
}

export const api = {
  getKeys: (params?: Record<string, string>): Promise<ApiKeyRecord[]> => {
    const qs = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<ApiKeyRecord[]>(`/keys${qs}`);
  },
  getKey: (id: string): Promise<ApiKeyRecord> => request<ApiKeyRecord>(`/keys/${id}`),
  createKey: (data: { providerId: string; friendlyName?: string; apiKey: string; projectId?: string | null; baseUrl?: string | null; accountLabel?: string | null; environment?: string; notes?: string | null; tags?: string[] }): Promise<ApiKeyRecord> =>
    request<ApiKeyRecord>("/keys", { method: "POST", body: JSON.stringify(data) }),
  updateKey: (id: string, data: Partial<{ friendlyName: string; projectId: string | null; baseUrl: string | null; accountLabel: string | null; environment: string; notes: string | null; tags: string[]; apiKey: string }>): Promise<ApiKeyRecord> =>
    request<ApiKeyRecord>(`/keys/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteKey: (id: string): Promise<void> => request<void>(`/keys/${id}`, { method: "DELETE" }),
  testKey: (id: string, mode: ApiTestMode = "lightweight"): Promise<ApiKeyTestResult> =>
    request<ApiKeyTestResult>(`/keys/${id}/test`, { method: "POST", body: JSON.stringify({ mode }) }),
  testAllKeys: (mode: ApiTestMode = "lightweight"): Promise<ApiKeyTestResult[]> =>
    request<ApiKeyTestResult[]>("/keys/test-all", { method: "POST", body: JSON.stringify({ mode }) }),

  validateProviders: (includeFreeGeneration = false): Promise<ProviderValidationReport> => request<ProviderValidationReport>("/providers/validate", { method: "POST", body: JSON.stringify({includeFreeGeneration}) }),
  getProviders: (): Promise<ProviderListItem[]> => request<ProviderListItem[]>("/providers"),
  getProvider: (id: string): Promise<ProviderDetail> => request<ProviderDetail>(`/providers/${id}`),

  getModels: (keyId: string): Promise<ProviderModelDto[]> => request<ProviderModelDto[]>(`/models/key/${keyId}`),
  refreshModels: (keyId: string): Promise<ModelRefreshResponse> =>
    request<ModelRefreshResponse>(`/models/key/${keyId}/refresh`, { method: "POST" }),
  testModel: (keyId: string, modelId: string, options?: { prompt: string; maxTokens: number; zeroCostOnly: boolean }): Promise<ModelTestResult> =>
    request<ModelTestResult>(`/models/key/${keyId}/test/${encodeURIComponent(modelId)}`, { method: "POST", body: options ? JSON.stringify(options) : undefined }),

  getTestHistory: (params?: Record<string, string>): Promise<TestHistoryEntry[]> => {
    const qs = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<TestHistoryEntry[]>(`/tests${qs}`);
  },
  getTestStats: (): Promise<TestStats> => request<TestStats>("/tests/stats"),

  runComparison: (data: CompareRequest): Promise<ComparisonResult[]> =>
    request<ComparisonResult[]>("/compare/run", { method: "POST", body: JSON.stringify(data) }),

  getUsage: (params?: Record<string, string>): Promise<UsageStats> => {
    const qs = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<UsageStats>(`/usage${qs}`);
  },
  getUsageChart: (params?: Record<string, string>): Promise<UsageChartPoint[]> => {
    const qs = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<UsageChartPoint[]>(`/usage/chart${qs}`);
  },

  getProjects: (): Promise<Project[]> => request<Project[]>("/projects"),
  createProject: (data: { name: string; description?: string | null; color?: string | null }): Promise<Project> =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(data) }),
  updateProject: (id: string, data: Partial<{ name: string; description: string | null; color: string | null }>): Promise<Project> =>
    request<Project>(`/projects/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteProject: (id: string): Promise<void> => request<void>(`/projects/${id}`, { method: "DELETE" }),

  getSettings: (): Promise<AppSettings> => request<AppSettings>("/settings"),
  updateSettings: (data: Partial<AppSettings>): Promise<AppSettings> =>
    request<AppSettings>("/settings", { method: "PUT", body: JSON.stringify(data) }),

  getRecentActivity: (): Promise<TestHistoryEntry[]> => request<TestHistoryEntry[]>("/history/recent"),
  getUpcomingResets: (): Promise<Array<{ keyId: string; keyName: string; providerId: string; resetAt: string | null }>> =>
    request<Array<{ keyId: string; keyName: string; providerId: string; resetAt: string | null }>>("/history/resets"),
};
