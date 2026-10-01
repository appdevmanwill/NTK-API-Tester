import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('node-fetch', () => ({ default: vi.fn() }));
import fetch from 'node-fetch';
import { GeminiAdapter } from '../providers/gemini-adapter.js';
const mocked = vi.mocked(fetch);
const response = (body: unknown) => ({ok:true,status:200,json:async()=>body}) as any;
const model = {name:'models/gemini-text',displayName:'Gemini text',inputTokenLimit:10000,outputTokenLimit:1000,supportedGenerationMethods:['generateContent']};
beforeEach(()=>mocked.mockReset());
describe('Gemini native contract (provider HTTP mocked)',()=>{
  it('uses native models and exactly one header authentication mechanism; reuses authenticated discovery',async()=>{
    mocked.mockResolvedValue(response({models:[model]}));
    const adapter = new GeminiAdapter('synthetic-gemini-key');
    expect(await adapter.testAuthentication()).toMatchObject({ok:true});
    const catalog = await adapter.listModels();
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
    expect(mocked.mock.calls[0][1]?.headers).toEqual({'x-goog-api-key':'synthetic-gemini-key'});
    expect(catalog.models[0]).toMatchObject({modelId:'gemini-text',contextLength:10000,maxOutputTokens:1000,endpointProtocol:'generate_content',pricingClassification:'unknown',inputPricePerMillionTokens:null});
  });
  it('paginates, deduplicates and does not manufacture prices or text for embedding/audio models',async()=>{
    mocked.mockResolvedValueOnce(response({models:[model],nextPageToken:'next'})).mockResolvedValueOnce(response({models:[model,{...model,name:'models/gemini-tts'},{name:'models/embedding',supportedGenerationMethods:['embedContent']},{}]}));
    const result = await new GeminiAdapter('synthetic-gemini-key').listModels();
    expect(result.models).toHaveLength(3);
    expect(result.models[1]).toMatchObject({supportsText:false,endpointProtocol:'unknown'});
    expect(result.models[2]).toMatchObject({supportsEmbeddings:true,endpointProtocol:'embeddings'});
    expect(mocked.mock.calls[1][0]).toContain('pageToken=next');
  });
  it('rejects malformed successful catalogs',async()=>{
    mocked.mockResolvedValue(response({models:'invalid'}));
    expect(await new GeminiAdapter('synthetic-gemini-key').testAuthentication()).toMatchObject({ok:false,error:'Gemini returned invalid model metadata'});
  });
  it('bounds repeated pagination without returning partial success',async()=>{
    mocked.mockResolvedValue(response({models:[model],nextPageToken:'same'}));
    expect(await new GeminiAdapter('synthetic-gemini-key').listModels()).toMatchObject({models:[],error:'Gemini pagination did not advance'});
  });
  it.each([[401,'API_KEY_INVALID','Invalid or revoked'],[403,'SERVICE_DISABLED','not enabled'],[403,'API_KEY_SERVICE_BLOCKED','restriction'],[429,'','rate limit'],[404,'','endpoint']])('sanitizes %i errors and omits raw provider identifiers',async(status,reason,expected)=>{
    mocked.mockResolvedValue({ok:false,status,text:async()=>JSON.stringify({error:{status:'PERMISSION_DENIED',message:'private project synthetic-gemini-key',details:[{reason}]}})} as any);
    const result = await new GeminiAdapter('synthetic-gemini-key').testAuthentication();
    expect(result.error).toContain(expected); expect(JSON.stringify(result)).not.toContain('synthetic-gemini-key'); expect(result.error).not.toContain('private project');
  });
  it('makes no generation if zero paid cost is not established',async()=>{
    expect(await new GeminiAdapter('synthetic-gemini-key').testModel('gemini-text','test',32,{zeroCostOnly:true})).toMatchObject({ok:false,inputTokens:null});
    expect(mocked).not.toHaveBeenCalled();
  });
  it('normalizes native text and observed tokens while omitting thought content',async()=>{
    mocked.mockResolvedValue(response({candidates:[{content:{parts:[{thought:true,text:'private thought'},{text:'OK'}]}}],usageMetadata:{promptTokenCount:5,candidatesTokenCount:2,totalTokenCount:9},modelVersion:'gemini-text-v1'}));
    const result = await new GeminiAdapter('synthetic-gemini-key').testModel('gemini-text','test',32);
    expect(result).toMatchObject({ok:true,response:'OK',inputTokens:5,outputTokens:2,totalTokens:9,providerReportedCost:null});
    expect(mocked.mock.calls[0][0]).toContain('/models/gemini-text:generateContent');
    expect(JSON.parse(mocked.mock.calls[0][1]?.body as string).generationConfig).toEqual({maxOutputTokens:32});
  });
});
