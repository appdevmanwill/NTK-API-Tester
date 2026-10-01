/** Pricing classification - cost-based, not access-based */
export type PricingClassification = 'free' | 'paid' | 'unknown';

/** Access classification describes this key's access; generation proves no billing fact. */
export type AccessClassification =
  | 'verified_generation'
  | 'verified_free_access'
  | 'verified_paid_access'
  | 'verified_access_unknown_billing'
  | 'listed_not_verified'
  | 'not_accessible'
  | 'unknown';

/** Source of model availability information */
export type ModelAvailabilitySource =
  | 'credential_scoped'
  | 'provider_catalog'
  | 'verified_generation'
  | 'unknown';

/** Canonical normalized model type - used everywhere */
export interface NormalizedModel {
  id: string;
  providerId: string;
  apiKeyId: string;
  modelId: string;
  modelName: string;
  pricingClassification: PricingClassification;
  accessClassification: AccessClassification;
  availabilitySource: ModelAvailabilitySource;
  inputPricePerMillionTokens: number | null;
  outputPricePerMillionTokens: number | null;
  requestPrice: number | null;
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
  available: boolean;
  lastCheckedAt: string | null;
}

/** Response from POST /models/key/:keyId/refresh */
export interface ModelRefreshResponse {
  models: NormalizedModel[];
  counts: {
    free: number;
    paid: number;
    unknown: number;
    total: number;
  };
  refreshedAt: string;
}
