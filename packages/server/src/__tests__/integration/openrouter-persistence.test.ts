/** Real production adapters/routes/migration/SQLite. Only provider HTTP is mocked. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('node-fetch', () => ({ default: vi.fn() }));
import fetch from 'node-fetch';
import express from 'express';
import request from 'supertest';
import { db, apiKeys, apiTests, providerModels, providerKeyData, usageRecords, quotaSnapshots } from '@ntk/db';
import { keysRouter } from '../../routes/keys.js';
import { modelsRouter } from '../../routes/models.js';
import { recordUsageBatch } from '../../services/usage-recorder.js';
const app = express(); app.use(express.json()); app.use('/api/keys', keysRouter); app.use('/api/models', modelsRouter);
const mocked = vi.mocked(fetch);
const metadata = { is_free_tier: true, usage: 17, usage_daily: 2, usage_weekly: 5, usage_monthly: 10, byok_usage: 4,
  include_byok_in_limit: false, is_management_key: false, is_provisioning_key: false, limit: null, limit_remaining: null, limit_reset: null,
  label: 'private-key-label', creator_user_id: 'private-user', rate_limit: { requests: 999 }, unknown_secret: 'private' };
const catalog = ['free-a','free-b','paid','incomplete:free'].map((id, i) => ({ id, name: id,
  architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  pricing: i < 2 ? { prompt: '0', completion: '0' } : i === 2 ? { prompt: '0.000002', completion: '0.000003' } : { prompt: '0' } }));
const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body, headers: new Map() }) as any;
beforeEach(() => {
  mocked.mockReset(); db.delete(providerKeyData).run(); db.delete(quotaSnapshots).run(); db.delete(usageRecords).run();
  db.delete(apiTests).run(); db.delete(providerModels).run(); db.delete(apiKeys).run();
});
async function lightweight() {
  const saved = await request(app).post('/api/keys').send({ providerId: 'openrouter', friendlyName: 'Offline OpenRouter contract', apiKey: 'synthetic-test-key' });
  expect(saved.status).toBe(201);
  mocked.mockResolvedValueOnce(response({ data: metadata })).mockResolvedValueOnce(response({ data: catalog }));
  const result = await request(app).post('/api/keys/' + saved.body.id + '/test').send({ mode: 'lightweight' });
  expect(result.status).toBe(200); return { id: saved.body.id, result: result.body };
}
describe('OpenRouter production persistence separation', () => {
  it('stores sanitized current-key data without creating observed usage; free tier still lists paid/unknown models', async () => {
    const { result } = await lightweight();
    expect(result).toMatchObject({ status: 'operational', models: { count: 4, freeCount: 2, paidCount: 1, unknownCount: 1 }, persisted: { providerKeyDataPersisted: true } });
    expect(mocked.mock.calls.map(c => c[0])).toEqual(['https://openrouter.ai/api/v1/key','https://openrouter.ai/api/v1/models']);
    expect(db.select().from(usageRecords).all()).toHaveLength(0);
    const snapshots = db.select().from(providerKeyData).all(); expect(snapshots).toHaveLength(1);
    expect(snapshots[0].providerId).toBe('openrouter'); expect(snapshots[0].dataJson).not.toContain('private');
    expect(JSON.stringify(result)).not.toContain('synthetic-test-key');
    expect(db.select().from(providerModels).all().every(m => m.accessClassification === 'listed_not_verified')).toBe(true);
    expect(db.select().from(quotaSnapshots).all()[0].requestsLimit).toBeNull();
  });
  it('one free generation creates one observation/history, a second snapshot, and promotes only that model', async () => {
    const { id } = await lightweight();
    mocked.mockResolvedValueOnce(response({ model: 'actual/free-a', choices: [{ message: { content: 'NTK OPENROUTER OK' } }], usage: { prompt_tokens: 8, completion_tokens: 5, total_tokens: 13, cost: 0 } }))
      .mockResolvedValueOnce(response({ data: metadata }));
    const tested = await request(app).post('/api/models/key/' + id + '/test/free-a').send({ prompt: 'Reply with exactly: NTK OPENROUTER OK', maxTokens: 32, zeroCostOnly: true });
    expect(tested.body).toMatchObject({ ok: true, actualModelId: 'actual/free-a', providerReportedCost: 0, estimatedCost: 0, observedUsagePersisted: true, testHistoryPersisted: true, providerKeyDataPersisted: true });
    expect(mocked).toHaveBeenCalledTimes(4);
    expect(mocked.mock.calls.slice(2).map(c => c[0])).toEqual(['https://openrouter.ai/api/v1/chat/completions','https://openrouter.ai/api/v1/key']);
    const body = JSON.parse(mocked.mock.calls[2][1]?.body as string);
    expect(body.model).toBe('free-a'); expect(body.models).toBeUndefined();
    expect(body.provider).toEqual({ max_price: { prompt: 0, completion: 0, request: 0 }, allow_fallbacks: true });
    const usage = db.select().from(usageRecords).all(); expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ source: 'ntk_tester_observed', totalTokens: 13, estimatedCost: 0, providerReportedCost: 0, actualModelId: 'actual/free-a' });
    const history = db.select().from(apiTests).all().filter(t => t.testType === 'generation'); expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ actualModelId: 'actual/free-a', providerReportedCost: 0, estimatedCost: 0 });
    expect(db.select().from(providerKeyData).all()).toHaveLength(2);
    const models = db.select().from(providerModels).all(); expect(models.filter(m => m.accessClassification === 'verified_generation').map(m => m.modelId)).toEqual(['free-a']);
    expect(models.filter(m => m.modelId !== 'free-a').every(m => m.accessClassification === 'listed_not_verified')).toBe(true);
  });
  it('does not overwrite differing provider cost with the independent zero-price estimate', async () => {
    const { id } = await lightweight();
    mocked.mockResolvedValueOnce(response({ model: 'actual/free-a', choices: [], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost: 0.001 } })).mockResolvedValueOnce(response({ data: metadata }));
    const result = await request(app).post('/api/models/key/' + id + '/test/free-a').send({ zeroCostOnly: true });
    expect(result.body).toMatchObject({ providerReportedCost: 0.001, estimatedCost: 0 });
    expect(db.select().from(usageRecords).all()[0]).toMatchObject({ providerReportedCost: 0.001, estimatedCost: 0 });
  });
  it('keeps an unknown-price estimate null in both the response and observed usage', async () => {
    const { id } = await lightweight();
    mocked.mockResolvedValueOnce(response({ model: 'actual/incomplete', choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 8, completion_tokens: 5, total_tokens: 13 } }))
      .mockResolvedValueOnce(response({ data: metadata }));
    const result = await request(app).post('/api/models/key/' + id + '/test/' + encodeURIComponent('incomplete:free')).send({ prompt: 'Offline fixture only', maxTokens: 16 });
    expect(result.body).toMatchObject({ ok: true, estimatedCost: null, pricingClassification: 'unknown' });
    expect(db.select().from(usageRecords).all()[0]).toMatchObject({ estimatedCost: null, providerReportedCost: null, source: 'ntk_tester_observed' });
    recordUsageBatch([{ apiKeyId: id, projectId: null, providerId: 'openrouter', modelId: 'incomplete:free', pricingClassification: 'unknown',
      inputTokens: 8, outputTokens: 5, totalTokens: 13, responseTimeMs: 1, status: 'success', errorMessage: null,
      model: { inputPricePerMillionTokens: 0, outputPricePerMillionTokens: null } as any }]);
    expect(db.select().from(usageRecords).all().map(u => u.estimatedCost)).toEqual([null, null]);
  });

  it('records a provider 429 without observed usage or false access promotion', async () => {
    const { id } = await lightweight();
    mocked.mockResolvedValueOnce({ ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'Rate limited Bearer synthetic-private-token' } }), headers: new Map([['retry-after','10']]) } as any)
      .mockResolvedValueOnce(response({ data: metadata }));
    const result = await request(app).post('/api/models/key/' + id + '/test/free-a').send({ zeroCostOnly: true });
    expect(result.body).toMatchObject({ ok: false, observedUsagePersisted: false, testHistoryPersisted: true, providerKeyDataPersisted: true,
      actualModelId: null, providerReportedCost: null, error: { code: 'rate_limited', httpStatus: 429 } });
    expect(JSON.stringify(result.body)).not.toContain('synthetic-private-token');
    expect(db.select().from(usageRecords).all()).toHaveLength(0);
    expect(db.select().from(providerKeyData).all()).toHaveLength(2);
    expect(db.select().from(providerModels).all().every(m => m.accessClassification === 'listed_not_verified')).toBe(true);
    expect(db.select().from(apiTests).all().filter(t => t.testType === 'generation')[0].status).toBe('fail');
    expect(mocked).toHaveBeenCalledTimes(4);
  });

  it('rejects paid or incomplete prices before any controlled generation request', async () => {
    const { id } = await lightweight();
    for (const model of ['paid','incomplete:free']) {
      const result = await request(app).post('/api/models/key/' + id + '/test/' + encodeURIComponent(model)).send({ zeroCostOnly: true });
      expect(result.status).toBe(409);
    }
    expect(mocked).toHaveBeenCalledTimes(2); expect(db.select().from(usageRecords).all()).toHaveLength(0);
  });
  it('persists only sanitized 429 diagnostics and keeps the immediate window separate from the daily counter', async () => {
    const { id } = await lightweight();
    const reset = 1_800_000_000;
    mocked.mockResolvedValueOnce({ ok: false, status: 429, text: async () => 'Bearer synthetic-private-token private-user',
      headers: new Map([['x-ratelimit-limit','20'], ['x-ratelimit-remaining','0'], ['x-ratelimit-reset',String(reset)], ['retry-after','15'], ['authorization','Bearer synthetic-private-token'], ['x-provider-id','private-user']]) } as any)
      .mockResolvedValueOnce(response({ data: { ...metadata, free_model_daily_requests: { limit: 50, remaining: 50, used: 0 } } }));
    const result = await request(app).post('/api/models/key/' + id + '/test/free-a').send({ zeroCostOnly: true });
    expect(result.body).toMatchObject({ ok: false, quota: { requestsLimit: 20, requestsRemaining: 0, retryAfterSeconds: 15,
      requestResetAt: new Date(reset * 1000).toISOString() }, providerKeyData: { free_model_daily_requests: { limit: 50, remaining: 50, used: 0 } },
      diagnostics: { httpStatus: 429, errorCode: 'rate_limited', retryable: true }, error: { retryAfterSeconds: 15 } });
    const history = db.select().from(apiTests).all().filter(t => t.testType === 'generation')[0];
    expect(JSON.parse(history.technicalDetail!)).toEqual(result.body.diagnostics);
    expect(JSON.parse(history.rateLimitHeaders!)).toEqual(result.body.diagnostics.rateLimitHeaders);
    expect(JSON.stringify(history)).not.toContain('private'); expect(JSON.stringify(result.body)).not.toContain('private');
    const snapshots = db.select().from(providerKeyData).all();
    expect(JSON.parse(snapshots[1].dataJson).free_model_daily_requests).toEqual({ limit: 50, remaining: 50, used: 0 });
    expect(db.select().from(quotaSnapshots).all()[1]).toMatchObject({ requestsLimit: 20, requestsRemaining: 0, retryAfterSeconds: 15 });
    expect(db.select().from(usageRecords).all()).toHaveLength(0);
    expect(db.select().from(providerModels).all().every(m => m.accessClassification === 'listed_not_verified')).toBe(true);
    expect(mocked).toHaveBeenCalledTimes(4);
  });
  it('persists unknown immediate quota/reset for a headerless 429 without losing the daily allowance', async () => {
    const { id } = await lightweight();
    mocked.mockResolvedValueOnce({ ok: false, status: 429, text: async () => '{}', headers: new Map() } as any)
      .mockResolvedValueOnce(response({ data: { ...metadata, free_model_daily_requests: { limit: 50, remaining: 50, used: 0 } } }));
    const result = await request(app).post('/api/models/key/' + id + '/test/free-a').send({ zeroCostOnly: true });
    expect(result.body).toMatchObject({ quota: { requestsLimit: null, requestsRemaining: null, requestResetAt: null, retryAfterSeconds: null },
      diagnostics: { rateLimitHeaders: {}, requestResetAt: null, retryAfterSeconds: null },
      providerKeyData: { free_model_daily_requests: { remaining: 50 } } });
    expect(db.select().from(quotaSnapshots).all()[1]).toMatchObject({ requestsLimit: null, requestsRemaining: null, requestResetAt: null });
    expect(db.select().from(usageRecords).all()).toHaveLength(0);
  });
});
