import { describe, expect, it } from 'vitest';
import { PROVIDER_REGISTRY } from '../providers/registry';
describe('canonical provider onboarding',()=>{
  it('covers every real and custom provider without unsafe URLs or fabricated universal free access',()=>{
    expect(PROVIDER_REGISTRY).toHaveLength(28);
    for(const provider of PROVIDER_REGISTRY){
      const setup=provider.onboarding; expect(setup).toBeDefined();
      for(const url of [setup?.apiKeyUrl,setup?.signupUrl,setup?.docsUrl,setup?.pricingUrl,setup?.sourceUrl]) if(url){const parsed=new URL(url);expect(parsed.protocol).toBe('https:');expect(parsed.username).toBe('');expect(parsed.password).toBe('');}
      if(provider.category==='custom'){expect(setup?.apiKeyUrl).toBeNull();expect(setup?.freeAccessStatus).toBe('unknown');}
      else {expect(setup?.apiKeyUrl).toBeTruthy();expect(setup?.sourceUrl).toBeTruthy();}
    }
  });
  it('cloud setup is distinct from simple single-key onboarding',()=>{
    for(const id of ['azure-openai','aws-bedrock','google-vertex','cloudflare','alibaba']) expect(PROVIDER_REGISTRY.find(p=>p.id===id)?.onboarding?.credentialAvailability).toBe('enterprise_or_cloud_setup');
  });
});

import { sanitizeProviderErrorDetail } from '../utils/error-sanitization';
it('redacts Google and Hugging Face credential shapes without truncation leakage',()=>{
 const google='AIza'+'A'.repeat(35); const hugging='hf_'+'B'.repeat(24);
 const value=sanitizeProviderErrorDetail('Rejected '+google+' '+hugging);
 expect(value).not.toContain(google); expect(value).not.toContain(hugging); expect(value).toContain('[REDACTED]');
});
