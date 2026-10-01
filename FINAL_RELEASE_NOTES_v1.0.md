# NTK API Tester v1.0 — Final release notes

Date: 2026-10-01 Africa/Lagos. Package versions 1.0.0. Local source-only application release. Final acceptance requires the adjacent immutable ZIP_VERIFICATION_FINAL.txt to show all exact cold extraction gates PASS without a manual server prestart. This file reports source validation; it does not fabricate a later archive result.

## What the application does

Manage encrypted local API credentials, discover provider models, run deliberate tests/comparisons, inspect histories and observed usage, and organize keys/projects. Model pricing, account access, NTK-observed usage and provider-reported usage remain distinct. No telemetry or public deployment is introduced.

## Provider architecture and onboarding

One canonical 28-provider registry supplies server/client metadata. Five special/native adapters implement Gemini, Anthropic, Groq, OpenRouter and OpenCode Zen. OpenAI uses the shared OpenAI-compatible adapter. Generic compatibility paths include xAI, Cerebras, NVIDIA, Mistral, DeepSeek, Together, Fireworks, DeepInfra, Hugging Face, Perplexity, Moonshot, Z.ai and SiliconFlow; these retain their existing unverified support labels. Custom OpenAI-compatible and Azure deployments require validated trusted configuration.

Cohere, Cloudflare Workers AI, Replicate, Alibaba, AWS Bedrock, Vertex AI and Custom Provider remain catalog/setup-only or unimplemented protocol entries. Adding a key does not implement their missing protocol. No provider was added and no support level was falsely promoted.

Official acquisition/setup destinations exist for 26 named providers; custom services use owner documentation. Get API Key/Setup, Official Docs, known pricing links and qualified free-access notes appear on Providers and Add API Key. Unknown pricing/entitlements stay unknown.

Validate All Configured Providers and npm run validate:providers use the same production services, continue independently after provider failures, and treat missing credentials as NOT CONFIGURED. Automatic generation remains zero-cost guarded; OpenRouter stays deferred. Individual explicit paid generation/comparison workflows remain owner-controlled.

## Accepted live status — September 30 evidence

| Provider | Retained evidence |
|---|---|
| Groq | LIVE GENERATION VERIFIED; previous successful generation retained. |
| OpenRouter | Auth/discovery verified; controlled generation deferred by external HTTP 429. |
| Google Gemini | Native auth/discovery verified; generation not performed under the zero-paid-inference policy because free tier was unconfirmed. |
| OpenCode Zen | Catalog/auth probe succeeded; one free-model generation returned HTTP 403, provider/account restriction. Catalog access alone does not prove inference permission. |
| Other 24 providers | NOT CONFIGURED; no missing credential is a core defect. |

No live generation, OpenRouter retry or Zen retry occurred in final closure. No assertion that all 28 providers are live tested. Current provider restrictions and future availability are outside core release acceptance. Full source-backed matrix remains MULTI_PROVIDER_VALIDATION_V16.md.

## Final closure changes

Replaced the fragile combined 30-second frontend-only startup/reuse harness with automatic isolated API/UI startup, dedicated ports, occupied-port refusal, production health gates, direct Node entrypoints and automatic process cleanup. Vite strict ports prevent silent fallback. Cold startup uses bounded readiness polling rather than arbitrary sleeps. Verification never relies on the owner's running app, retained database or master key.

Portable Windows launchers now use the same accepted packages/server/data location as npm workspace launch; obsolete machine paths and broad frontend binding were removed. START-NTK-API-Tester.cmd is the obvious novice entrypoint, installs locked dependencies when missing, waits for readiness and opens the local browser. Existing launch filenames remain supported. A legacy root data folder is preserved separately. No UI redesign, schema change, dependency update or new feature cycle.

## Validation and security

Source npm ci, npm run verify and runtime audit all exit 0. Shared 24 + unit 237 + real SQLite integration 64 + migration 25 + responsive 306 + onboarding 8 = **664 unique passing tests**. All type checks and builds PASS; runtime vulnerabilities **zero**. External provider HTTP is mocked in integration/contracts; actual browser bootstrap uses an empty isolated SQLite backend. Two added onboarding cases cover real proxy/readiness/isolation/CORS and configured-provider UI.

AES-256-GCM, loopback operation, strict CORS, trusted fixed endpoints, secret redaction and Drizzle's stable 0.45.2 security fix are retained. Master key plus database still allows decryption, so protect the complete runtime folder. Review source excludes those files and any real credential material. Six moderate development-inclusive findings remain the documented V13 non-blocking deferral.

Known limits: Windows/local verification only; production, physical devices and Safari not verified. Generic providers retain unverified live status; cloud/catalog entries may need protocol implementation; pricing links and free entitlements can change. Public hosting requires separate authorization and security design. Development credential revocation remains deferred to owner-led deployment preparation.

Keep the FINAL ZIP and ZIP_VERIFICATION_FINAL.txt together. Exact cold proof must pass before independent final audit. See README, SECURITY.md, docs/BACKUP_RESTORE.md and DEPLOYMENT_CREDENTIAL_CLEANUP.md for concise user guidance.
