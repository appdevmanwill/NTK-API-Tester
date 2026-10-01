import type { ProviderMetadata } from '@ntk/shared';
const FREE_LABELS: Record<string, string> = {free_tier:'Free tier available',free_mode:'Free mode available',trial_or_credit_possible:'Trial/credits may be available',paid_only:'Billing required',unknown:'Availability unknown'};
export default function ProviderOnboarding({ provider }: {provider: ProviderMetadata}) {
 const setup = provider.onboarding;
 const requiresSetup = setup?.credentialAvailability === 'enterprise_or_cloud_setup';
 return <div className="mt-3 space-y-2">
  <span className="badge-neutral">{FREE_LABELS[setup?.freeAccessStatus ?? 'unknown']}</span>
  {requiresSetup && <span className="badge-info ml-2">Cloud account required</span>}
  <p className="text-xs text-gray-600 break-words">{setup?.freeAccessNotes ?? 'Check the provider account requirements.'}</p>
  <div className="flex flex-wrap gap-2">
   {setup?.apiKeyUrl ? <a className="btn-primary text-xs min-h-[44px]" href={setup.apiKeyUrl} target="_blank" rel="noopener noreferrer">{requiresSetup ? 'Setup required' : 'Get API Key'}</a> : <span className="text-xs text-gray-600">Setup required — use your service owner’s documentation</span>}
   {setup?.docsUrl && <a className="btn-secondary text-xs min-h-[44px]" href={setup.docsUrl} target="_blank" rel="noopener noreferrer">Official Docs</a>}
   {setup?.pricingUrl && <a className="btn-secondary text-xs min-h-[44px]" href={setup.pricingUrl} target="_blank" rel="noopener noreferrer">Pricing / Free Tier</a>}
  </div>
 </div>;
}
