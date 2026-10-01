export interface TestHistoryEntry {
  id: string;
  apiKeyId: string;
  providerId: string;
  providerName: string;
  keyLabel: string;
  projectId: string | null;
  testType: string;
  model: string | null;
  modelName: string;
  status: string;
  statusLabel: string | null;
  message: string | null;
  technicalDetail: string | null;
  responseTimeMs: number | null;
  timestamp: string;
}

/** Stats from GET /tests/stats */
export interface TestStats {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  avgResponseTimeMs: number;
  byProvider: Record<string, number>;
}
