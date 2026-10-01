import fetch from 'node-fetch';
import { OpenAICompatibleAdapter } from './openai-compatible.js';
import type { AuthTestResult, GenerationOptions, NormalizedGenerationResult } from './provider-adapter.js';
import type { NormalizedModel } from '@ntk/shared';
import { sanitizeProviderErrorDetail } from '@ntk/shared';
/** Native Gemini metadata/authentication; never sends a key in a URL or Bearer header. */
export class GeminiAdapter extends OpenAICompatibleAdapter {
    private authStatus: number | null = null;
    private authCode: string | null = null;
    private catalog: NormalizedModel[] | null = null;
    constructor(apiKey: string, baseUrl = 'https://generativelanguage.googleapis.com/v1beta') {
        super({ providerId: 'google-gemini', baseUrl, apiKey, authHeader: 'x-goog-api-key', authPrefix: '' });
    }
    async testAuthentication(): Promise<AuthTestResult> {
        this.catalog = null;
        this.authStatus = null;
        this.authCode = null;
        const result = await this.listModels();
        return { ok: !result.error, error: result.error, diagnostics: { httpStatus: this.authStatus, providerErrorCode: this.authCode, endpoint: `${this.url}/models`, authenticationMethod: "x-goog-api-key" } };
    }
    async listModels(): Promise<{
        models: NormalizedModel[];
        error?: string;
    }> {
        if (this.catalog)
            return { models: this.catalog };
        const models = new Map<string, NormalizedModel>();
        const seenTokens = new Set<string>();
        let pageToken: string | undefined;
        const signal = AbortSignal.timeout(30000);
        try {
            for (let page = 0; page < 20; page++) {
                const query = new URLSearchParams({ pageSize: '1000' });
                if (pageToken)
                    query.set('pageToken', pageToken);
                const res = await fetch(`${this.url}/models?${query}`, { headers: this.authHeaders, signal });
                this.authStatus = res.status;
                if (!res.ok)
                    return { models: [], error: this.safeFailure(res.status, await res.text()) };
                const data = await res.json() as any;
                if (!Array.isArray(data.models))
                    return { models: [], error: 'Gemini returned invalid model metadata' };
                for (const raw of data.models) {
                    if (typeof raw.name !== 'string' || !/^models\/[A-Za-z0-9._-]+$/.test(raw.name))
                        continue;
                    const id = raw.name.slice(7);
                    const methods = Array.isArray(raw.supportedGenerationMethods) ? raw.supportedGenerationMethods.filter((v: unknown) => typeof v === 'string') : [];
                    // generateContent alone also covers image/audio models; don't infer text-only suitability.
                    const text = methods.includes('generateContent') && !/(image|tts|audio|robot|veo|lyria)/i.test(id);
                    models.set(id, {
                        id, modelId: id, modelName: typeof raw.displayName === 'string' ? raw.displayName : id,
                        providerId: this.providerId, apiKeyId: '', pricingClassification: 'unknown',
                        inputPricePerMillionTokens: null, outputPricePerMillionTokens: null, requestPrice: null,
                        contextLength: this.tokenLimit(raw.inputTokenLimit), maxOutputTokens: this.tokenLimit(raw.outputTokenLimit),
                        supportsText: text, supportsEmbeddings: methods.includes('embedContent'),
                        supportsVision: null, supportsAudioInput: null, supportsAudioOutput: null,
                        supportsTools: null, supportsImageGeneration: null, supportsStructuredOutput: null,
                        endpointProtocol: text ? 'generate_content' : methods.includes('embedContent') ? 'embeddings' : 'unknown',
                        available: true, lastCheckedAt: new Date().toISOString(),
                        accessClassification: 'listed_not_verified', availabilitySource: 'provider_catalog',
                    });
                }
                if (!data.nextPageToken) {
                    this.catalog = [...models.values()];
                    return { models: this.catalog };
                }
                if (typeof data.nextPageToken !== 'string' || seenTokens.has(data.nextPageToken))
                    throw new Error('Gemini pagination did not advance');
                pageToken = data.nextPageToken;
                seenTokens.add(data.nextPageToken);
            }
            throw new Error('Gemini catalog exceeded the bounded pagination limit');
        }
        catch (error) {
            return { models: [], error: sanitizeProviderErrorDetail(error instanceof Error ? error.message : String(error)) || 'Gemini discovery failed' };
        }
    }
    private tokenLimit(value: unknown): number | null {
        return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
    }
    private safeFailure(status: number, body: string): string {
        // Allowlisted categories only; raw Google details can contain project IDs or credentials.
        let code = '';
        let reason = '';
        try {
            const parsed = JSON.parse(body);
            code = parsed.error?.status || '';
            reason = parsed.error?.details?.map((d: any) => d.reason || '').join(' ') || '';
        }
        catch { /* non-JSON provider response */ }
        this.authCode = typeof code === "string" && /^[A-Z_]{1,64}$/.test(code) ? code : null;
        if (reason.includes('SERVICE_DISABLED'))
            return `HTTP ${status}: Gemini API is not enabled for this project`;
        if (reason.includes('API_KEY_INVALID') || status === 401)
            return `HTTP ${status}: Invalid or revoked API key`;
        if (status === 403)
            return `HTTP 403: This Gemini credential has a project, key restriction, or permission issue`;
        if (status === 429)
            return `HTTP 429: Provider rate limit reached`;
        if (status === 404)
            return `HTTP 404: Gemini endpoint or model is unavailable`;
        const safeCode = typeof code === 'string' && /^[A-Z_]{1,64}$/.test(code) ? ` (${code})` : '';
        return `HTTP ${status}${safeCode}: Gemini request failed`;
    }
    async testModel(modelId: string, prompt = 'Say hello in one sentence.', maxTokens = 50, options?: GenerationOptions): Promise<NormalizedGenerationResult> {
        const start = Date.now();
        const empty = { inputTokens: null, outputTokens: null, totalTokens: null };
        if (options?.zeroCostOnly)
            return { ok: false, ...empty, responseTimeMs: 0, error: 'Gemini project billing tier is not verified; paid generation was skipped' };
        if (!/^[A-Za-z0-9._-]+$/.test(modelId))
            return { ok: false, ...empty, responseTimeMs: 0, error: 'Invalid Gemini model ID' };
        try {
            const res = await fetch(`${this.url}/models/${modelId}:generateContent`, {
                method: 'POST', headers: { ...this.authHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens } }),
                signal: AbortSignal.timeout(30000),
            });
            if (!res.ok)
                return { ok: false, ...empty, responseTimeMs: Date.now() - start, error: this.safeFailure(res.status, await res.text()) };
            const data = await res.json() as any;
            const response = data.candidates?.[0]?.content?.parts?.filter((p: any) => !p.thought && typeof p.text === 'string').map((p: any) => p.text).join('') || '';
            const usage = data.usageMetadata;
            return { ok: response.length > 0, response, error: response ? undefined : 'Gemini returned no text response',
                inputTokens: this.tokenCount(usage?.promptTokenCount), outputTokens: this.tokenCount(usage?.candidatesTokenCount),
                totalTokens: this.tokenCount(usage?.totalTokenCount), actualModelId: typeof data.modelVersion === 'string' ? data.modelVersion : null,
                providerReportedCost: null, responseTimeMs: Date.now() - start };
        }
        catch (error) {
            return { ok: false, ...empty, responseTimeMs: Date.now() - start, error: sanitizeProviderErrorDetail(String(error)) || 'Gemini request failed' };
        }
    }
    private tokenCount(value: unknown): number | null { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null; }
}
