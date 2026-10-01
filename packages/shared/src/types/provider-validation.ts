import type { ApiKeyTestResult } from './api-key-test-result';
import type { ModelTestResult } from './model-test-result';
import type { ProviderOnboarding } from './provider';
export interface ProviderKeyValidation {
    keyId: string;
    authentication: string;
    discovery: string;
    metadata: string;
    modelCount: number;
    generation: string;
    generationModel: string | null;
    quota: string;
    observedUsage: string;
    persistence: string;
    overall: string;
    reason: string;
    lightweight: ApiKeyTestResult | null;
    generated: ModelTestResult | null;
}
export interface ProviderValidationRow {
    providerId: string;
    providerName: string;
    configured: boolean;
    overall: string;
    onboarding: ProviderOnboarding | null;
    keys: ProviderKeyValidation[];
}
export interface ProviderValidationReport {
    startedAt: string;
    completedAt: string;
    paidInferenceBudget: 0;
    includesFreeGeneration: boolean;
    providers: ProviderValidationRow[];
}
