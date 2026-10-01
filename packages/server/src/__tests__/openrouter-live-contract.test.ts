import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('node-fetch', () => ({ default: vi.fn() }));
import fetch from 'node-fetch';
import { OpenRouterAdapter } from '../providers/openrouter-adapter.js';
import { normalizeOpenRouterKeyData } from '@ntk/shared';
const mocked = vi.mocked(fetch);
const adapter = () => new OpenRouterAdapter({ baseUrl: 'https://untrusted.invalid', apiKey: 'synthetic-test-key' });
const response = (body: unknown, status = 200, headers: Record<string,string> = {}) => ({ ok: status === 200, status,
  json: async () => body, text: async () => JSON.stringify(body), headers: new Map(Object.entries(headers)) }) as any;
const keyData = { is_free_tier: true, usage: 12, usage_daily: 2, usage_weekly: 4, usage_monthly: 8,
  byok_usage: 1, byok_usage_daily: 0, byok_usage_weekly: 1, byok_usage_monthly: 1,
  is_management_key: false, is_provisioning_key: false, include_byok_in_limit: true,
  limit: null, limit_remaining: null, limit_reset: null, expires_at: null };
beforeEach(() => mocked.mockReset());
describe('OpenRouter current official contract', () => {
  it('allowlists current key fields and excludes identifiers, labels, unknown fields and deprecated limits', () => {
    const result = normalizeOpenRouterKeyData({ ...keyData, label: 'synthetic-private-label', creator_user_id: 'private-user',
      organization_id: 'private-org', workspace_id: 'private-workspace', unknown: { secret: 'private' },
      rate_limit: { requests: 999, interval: '1h' }, free_model_daily_requests: { limit: 50, remaining: 0, used: 50, private: 'private' } });
    expect(result).toEqual({ ...keyData, free_model_daily_requests: { limit: 50, remaining: 0, used: 50 } });
    expect(JSON.stringify(result)).not.toContain('private');
  });
  it('rejects invalid key shapes and does not fabricate absent usage', () => {
    expect(normalizeOpenRouterKeyData({ is_free_tier: 'true' })).toBeNull();
    expect(normalizeOpenRouterKeyData({ is_free_tier: false, usage: NaN, byok_usage: -1 })).toEqual({ is_free_tier: false });
  });
  it('uses one canonical key read for auth/quota/key-data, with no deprecated request budget', async () => {
    mocked.mockResolvedValue(response({ data: { ...keyData, rate_limit: { requests: 999 } } }));
    const a = adapter(); expect(await a.testAuthentication()).toEqual({ ok: true });
    expect((await a.getQuota())?.requestsLimit).toBeNull(); expect((await a.getQuota())?.requestsRemaining).toBeNull();
    expect(await a.getKeyData()).toEqual(keyData); expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/key');
  });
  it('keeps the documented daily counter separate from monetary monthly cadence', async () => {
    mocked.mockResolvedValue(response({ data: { ...keyData, limit: 3, limit_remaining: 2, limit_reset: 'monthly',
      free_model_daily_requests: { limit: 50, remaining: 0, used: 50 } } }));
    const q = await adapter().getQuota(); expect(q).toMatchObject({ requestsLimit: 50, requestsRemaining: 0,
      creditsRemaining: 2, limitResetCadence: 'monthly', limitResetAt: null });
    expect(q?.requestResetAt).toMatch(/T00:00:00.000Z$/);
  });
  it('does not substitute a plan limit for invalid or absent daily counters', async () => {
    mocked.mockResolvedValue(response({ data: { ...keyData, limit_reset: 'daily', free_model_daily_requests: { limit: 50, used: 0 } } }));
    expect(await adapter().getQuota()).toMatchObject({ requestsRemaining: null, requestsLimit: null, requestResetAt: null });
  });
  it('classifies complete per-token prices independently of tier/ID, with text output and deduplication', async () => {
    const model = (id: string, pricing: unknown, output = ['text']) => ({ id, pricing, architecture: { input_modalities: ['text'], output_modalities: output }, top_provider: { max_completion_tokens: 512 } });
    mocked.mockResolvedValue(response({ data: [model('free', { prompt: '0', completion: '0' }), model('paid', { prompt: '0.000002', completion: '0.000003' }),
      model('missing:free', { prompt: '0' }), model('bad', { prompt: '0bad', completion: '0' }), model('image', { prompt: '0', completion: '0' }, ['image']), model('free', { prompt: '0', completion: '0' })] }));
    const { models } = await adapter().listModels(); expect(models).toHaveLength(5);
    expect(models.map(m => m.pricingClassification)).toEqual(['free','paid','unknown','unknown','free']);
    expect(models[1]).toMatchObject({ inputPricePerMillionTokens: 2, outputPricePerMillionTokens: 3, maxOutputTokens: 512 });
    expect(models.every(m => m.accessClassification === 'listed_not_verified')).toBe(true);
    expect(models[4]).toMatchObject({ supportsText: false, endpointProtocol: null });
    expect(mocked).toHaveBeenCalledTimes(1); // discovery does not perform another /key read
  });
  it('permits same-model provider failover under zero-price constraints without a model fallback list', async () => {
    mocked.mockResolvedValue(response({ model: 'returned/model', choices: [{ message: { content: 'NTK OPENROUTER OK' } }], usage: { prompt_tokens: 8, completion_tokens: 5, total_tokens: 13, cost: 0 } }));
    const result = await adapter().testModel('specific/model:free', 'Reply with exactly: NTK OPENROUTER OK', 32, { zeroCostOnly: true });
    expect(result).toMatchObject({ ok: true, actualModelId: 'returned/model', providerReportedCost: 0, inputTokens: 8, outputTokens: 5, totalTokens: 13 });
    const body = JSON.parse(mocked.mock.calls[0][1]?.body as string);
    expect(body).toMatchObject({ model: 'specific/model:free', max_tokens: 32, reasoning: { enabled: false, exclude: true }, plugins: [], provider: { max_price: { prompt: 0, completion: 0, request: 0 }, allow_fallbacks: true } });
    expect(body.models).toBeUndefined(); expect(body.tools).toBeUndefined();
  });
  it('preserves absent provider response cost/model as unknown', async () => {
    mocked.mockResolvedValue(response({ choices: [{ message: { content: 'OK' } }] }));
    expect(await adapter().testModel('specific/model')).toMatchObject({ actualModelId: null, providerReportedCost: null, inputTokens: null });
  });
  it('sanitizes provider authentication and generation error bodies through the common layer', async () => {
    mocked.mockResolvedValue(response({ error: { message: 'Bearer synthetic-private-token private-user' } }, 401));
    const a = adapter(); expect((await a.testAuthentication()).error).not.toContain('synthetic-private-token');
    expect((await a.testModel('model')).error).not.toContain('synthetic-private-token');
  });
  it('retains current generic 429 headers without inventing success headers', async () => {
    mocked.mockResolvedValue(response({}, 429, { 'x-ratelimit-limit': '20', 'x-ratelimit-remaining': '0', 'retry-after': '15' }));
    const a = adapter(); await a.testModel('model');
    expect(a.getQuotaFromHeaders()).toMatchObject({ requestsLimit: 20, requestsRemaining: 0, retryAfterSeconds: 15 });
  });
  it('prioritizes the entire immediate 429 window and independently retains daily data', async () => {
    const reset = 1_800_000_000;
    mocked.mockResolvedValueOnce(response({}, 429, { 'x-ratelimit-limit': '20', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset), 'retry-after': '15', authorization: 'synthetic-private-token' }))
      .mockResolvedValueOnce(response({ data: { ...keyData, free_model_daily_requests: { limit: 50, remaining: 50, used: 0 } } }));
    const a = adapter(); const result = await a.testModel('model');
    expect(await a.getQuota()).toMatchObject({ requestsLimit: 20, requestsRemaining: 0,
      requestResetAt: new Date(reset * 1000).toISOString(), retryAfterSeconds: 15, replenishmentMode: 'unknown' });
    expect(await a.getKeyData()).toMatchObject({ free_model_daily_requests: { limit: 50, remaining: 50, used: 0 } });
    expect(result.diagnostics).toMatchObject({ httpStatus: 429, errorCode: 'rate_limited', retryable: true, retryAfterSeconds: 15,
      rateLimitHeaders: { 'x-ratelimit-limit': 20, 'x-ratelimit-remaining': 0, 'x-ratelimit-reset': reset, 'retry-after': 15 } });
    expect(JSON.stringify(result)).not.toContain('synthetic-private-token'); expect(mocked).toHaveBeenCalledTimes(2);
  });
  it.each([{}, { 'retry-after': '15' }, { 'x-ratelimit-limit': '-1', 'x-ratelimit-remaining': '0oops', 'x-ratelimit-reset': 'invalid', 'retry-after': '1.5' }])
    ('does not fill absent/invalid immediate fields with a daily counter: %j', async headers => {
      mocked.mockResolvedValueOnce(response({}, 429, headers as Record<string,string>))
        .mockResolvedValueOnce(response({ data: { ...keyData, free_model_daily_requests: { limit: 50, remaining: 50, used: 0 } } }));
      const a = adapter(); await a.testModel('model');
      expect(await a.getQuota()).toMatchObject({ requestsLimit: null, requestsRemaining: null, requestResetAt: null, replenishmentMode: 'unknown' });
      expect(await a.getKeyData()).toMatchObject({ free_model_daily_requests: { remaining: 50 } });
    });
  it('does not fabricate a reset from a relative/ambiguous reset header or Retry-After', async () => {
    mocked.mockResolvedValue(response({}, 429, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '15', 'retry-after': '15' }));
    const a = adapter(); const result = await a.testModel('model');
    expect(a.getQuotaFromHeaders()).toMatchObject({ requestsRemaining: 0, requestsLimit: null, requestResetAt: null });
    expect(result.diagnostics?.requestResetAt).toBeNull();
  });
  it('clears old response diagnostics when a reused adapter encounters a network failure', async () => {
    mocked.mockResolvedValueOnce(response({}, 429, { 'retry-after': '15' })).mockRejectedValueOnce(new Error('Network unavailable'));
    const a = adapter(); await a.testModel('model'); const result = await a.testModel('model');
    expect(result.diagnostics).toMatchObject({ httpStatus: null, retryAfterSeconds: null, rateLimitHeaders: {}, requestResetAt: null });
  });
  it('classifies positive per-request charges as paid even with zero token prices', async () => {
    mocked.mockResolvedValue(response({ data: [{ id: 'fee:free', pricing: { prompt: '0', completion: '0', request: '0.001' } }] }));
    expect((await adapter().listModels()).models[0]).toMatchObject({ pricingClassification: 'paid', requestPrice: 0.001 });
  });
});
