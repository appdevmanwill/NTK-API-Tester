import type { ApiKeyStatus } from './status';

/** Canonical environment values */
export type ApiKeyEnvironment = 'production' | 'testing' | 'local';

/** Test mode for API key testing */
export type ApiTestMode = 'lightweight' | 'full';

export interface ApiKeyRecord {
  id: string;
  providerId: string;
  friendlyName: string;
  projectId: string | null;
  accountLabel: string | null;
  environment: ApiKeyEnvironment;
  notes: string | null;
  tags: string[];
  maskedKey: string;
  baseUrl: string | null;
  status: ApiKeyStatus;
  freeModelCount: number;
  paidModelCount: number;
  unknownModelCount: number;
  lastTestedAt: string | null;
  lastSuccessfulTestAt: string | null;
  quotaRemaining: number | null;
  quotaResetAt: string | null;
  requestsRemaining: number | null;
  totalRequests: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKeyCreateInput {
  providerId: string;
  friendlyName: string;
  projectId: string | null;
  accountLabel: string | null;
  environment: ApiKeyEnvironment;
  notes: string | null;
  tags: string[];
  apiKey: string;
  baseUrl: string | null;
}

export type ApiKeyUpdateInput = Partial<Omit<ApiKeyCreateInput, 'apiKey'>> & { apiKey?: string };