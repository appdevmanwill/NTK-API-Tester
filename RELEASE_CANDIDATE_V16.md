# V16 release-candidate assessment

Date: 2026-09-30. Source-only local Windows review candidate. This assessment must be read with VERIFY_RESULTS.txt and the adjacent immutable ZIP_VERIFICATION_V16.txt; the latter records the final SHA-256 and independent fresh-extraction gates. No deployment, release publication, production connection or paid inference was authorized or performed.

## Core and external-provider boundaries

Core status: READY WITH EXTERNAL PROVIDER LIMITATION, subject to the recorded final and exact-ZIP verification gates. Missing credentials and upstream account restrictions are not core application failures. No unresolved blocking application defect is known in this scope.

Groq retains successful live generation evidence, with no new V16 generation. Gemini native auth/discovery passed live with 61 distinct models, but generation is REQUIRES PAID VALIDATION because discovery cannot prove a free project tier. OpenRouter auth/discovery passed with 464 models; controlled generation remains deferred and no V16 retry occurred. OpenCode Zen auth/catalog passed with 79 models; its only V16 free big-pickle generation returned HTTP 403. The exact restriction is not exposed. No charge, response tokens or new observed-usage record was returned; zero estimated price is not provider billing evidence.

Every other registry provider has no saved credential and is NOT CONFIGURED. Registry support levels are retained: catalog-only/cloud setup entries are onboarding listings, not implemented native integrations. Unverified compatible entries have not been promoted to live support. Successful HTTP catalog discovery does not prove inference permission.

| Provider | Release assessment | Reason / remaining validation |
|---|---|---|
| OpenAI | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Google Gemini | REQUIRES PAID VALIDATION | Model discovery does not expose project billing tier; $0 testing cannot be confirmed. |
| Anthropic | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| OpenRouter | READY WITH EXTERNAL PROVIDER LIMITATION | V16 does not retry OpenRouter generation. Authentication/discovery and generation are independent. |
| OpenCode Zen | READY WITH EXTERNAL PROVIDER LIMITATION | Provider request failed with HTTP 403 |
| Groq | READY | Preserved successful generation evidence; no redundant request. |
| xAI / Grok | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Cerebras | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| NVIDIA | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Mistral | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| DeepSeek | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Cohere | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Together AI | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Fireworks AI | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| DeepInfra | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Hugging Face | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Cloudflare Workers AI | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Replicate | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Perplexity | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Moonshot / Kimi | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Z.ai / GLM | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Alibaba / Qwen / DashScope | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| SiliconFlow | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Azure OpenAI / Azure AI | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| AWS Bedrock | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Google Vertex AI | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Custom OpenAI-Compatible API | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |
| Custom Provider | NOT CONFIGURED | No credential; onboarding available, live validation NOT TESTED. |

## Delivered scope

Native Gemini adapter; safe authentication diagnostics; canonical onboarding metadata for all 28 registry entries; official setup links for 26 named providers, source-backed free labels, explicit unknown pricing/entitlements; Providers and Add API Key onboarding; consolidated validation endpoint/UI/CLI using the same production services; strict zero-cost generation guards; historical generation-access preservation; provider-outage classification; strengthened secret redaction. No schema, encryption format or dependency changes.

## Validation and limitations

See VERIFY_RESULTS.txt for actual full-suite counts, type checks, build and runtime audit. Real SQLite integration uses Express, Drizzle, better-sqlite3 and the production migration module; only external provider HTTP is mocked. Automated responsive/onboarding tests are offline acceptance checks. Actual configured-provider browser evidence and live upstream outcomes are separately retained in docs/evidence/v16. No Safari, physical-device, authenticated onboarding-console or production performance validation is claimed.

Official setup addresses were checked against public provider documentation on 2026-09-30; protected consoles were not all authenticated. Nine pricing links remain explicitly unknown/not applicable. The custom services have no provider-owned public signup pages. Future pricing, model availability and provider restrictions may change.

## Security, preservation and rollback

Encrypted local credentials, the encryption master key and runtime database stay outside the archive. Staging/extraction enforce a source allowlist, forbidden runtime paths and token-pattern scans. Screenshots were inspected; the Add Key screenshot has an empty password field. Pattern scans are evidence, not a claim that arbitrary secrets can always be recognized.

Accepted V15 archive retained unchanged: NTK-API-Tester-Core-Review-v15-openrouter-closure.zip, SHA-256 5C1EC1553C9A59B1ED22332C759F78C89AC89387A057C92F931E0679C0EB3DD2. Accepted prior reports are retained in docs/evidence/v15/accepted-review. Pre-edit source checkpoint remains in excluded local .agent-work/v16. Rollback uses preserved V15 source with the existing untouched encryption key/database; no data migration rollback is required.

The verified V16 archive is immutable. Its final proof is adjacent, not inserted by rebuilding it afterward. Credential cleanup and account-side revocation remain owner-managed when development/testing ends and deployment preparation begins.
