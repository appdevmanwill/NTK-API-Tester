# NTK API Tester — V16 review handoff

Outcome: consolidated multi-provider validation and onboarding implemented; full isolated source verification PASS (662 tests, type checks, client/server builds), runtime audit zero. Core READY WITH EXTERNAL PROVIDER LIMITATION. The adjacent ZIP_VERIFICATION_V16.txt is the authority for the immutable exact-archive hash and fresh-extraction proof. No deployment or production mutation.

## Gemini and provider outcomes

Same encrypted saved Gemini credential now passes native authentication/discovery, HTTP 200 with 61 models. Original documented compatibility endpoint returned HTTP 404; its upstream reason is unknown. The native adapter resolves discovery; no key re-entry, restriction modification or billing change. Native model metadata/prices preserve unknown fields. Gemini generation skipped because project free billing tier was not established.

Groq: 11 models, accepted successful openai/gpt-oss-20b generation retained; no new generation. OpenRouter: 464 models, current provider metadata refreshed; controlled generation remains deferred, no retry. Newer pre-existing owner/local history is preserved separately and not claimed as an agent-witnessed controlled success. Zen: 79 models; one documented zero-price big-pickle text call returned HTTP 403 with no response tokens, charge data, usage observation or access promotion. Exact account restriction unknown. Other 24 providers NOT CONFIGURED; no absent-key test failures.

## Implementation and evidence

Shared registry: 28 onboarding records, 26 official acquisition/setup destinations, 19 pricing links, dated source-backed notes; custom pages and unknown prices remain explicit. Providers and Add API Key use canonical server metadata, accessible links and safe external attributes. Cloud/catalog-only support levels are preserved, not promoted.

Reusable POST /api/providers/validate, Providers one-click action and npm run validate:providers use the production key/model services. Default lightweight; -- --free enables bounded documented free testing. Every provider/key processed independently; no paid automatic inference; prior generation successes preserved.

Fixed native Gemini discovery, catalog failure handling, generation-access loss on rediscovery/manual refresh, outage classification, safe Zen selection, embeddings/text selection and secret redaction. No schema/encryption/dependency changes. Source details: packages/server/src/providers/gemini-adapter.ts; packages/server/src/services/{key-validation,model-validation,provider-validation}.ts; packages/shared/src/providers/onboarding.ts; packages/client/src/components/ProviderOnboarding.tsx; Providers/API Keys/Models UI. New real SQLite, native adapter, shared and browser contracts are included.

See MULTI_PROVIDER_VALIDATION_V16.md for every provider, source links and live matrix; RELEASE_CANDIDATE_V16.md for per-provider readiness; VERIFY_RESULTS.txt for full logs/counts; docs/evidence/v16 for sanitized live/runtime projections and inspected screenshots. Actual browser evidence and offline regression are separately labeled. Physical-device/Safari/production/cloud account setup remain NOT VERIFIED.

## Preservation, cost and security

Pre-edit source preserved locally in excluded .agent-work/v16; accepted V15 reports copied under docs/evidence/v15/accepted-review. V15 ZIP unchanged, SHA-256 5C1EC1553C9A59B1ED22332C759F78C89AC89387A057C92F931E0679C0EB3DD2. No encrypted credentials or master key were removed/replaced. Original database and historical usage retained. All-time usage counts are not new V16 usage.

Paid inference $0. Only one new documented free Zen request, failed 403. Runtime vulnerabilities zero; six moderate development-inclusive findings remain under the accepted V13 deferral. Packaging allowlist excludes runtime databases, encryption key, env files, browser credential storage, dependencies/build outputs and work/test directories. Screenshots have no raw-key entry. Stage/extract token-pattern scans are supplemented by those structural exclusions and visual inspection.

Version: V16 delivery phase, package versions 1.0.0. Rollback: preserved V15 source/archive and unchanged existing local database/master key; no migration rollback needed. Exact ZIP stays immutable after verification; proof receipt is adjacent. Next action: review the candidate and resolve external provider/account restrictions only when desired; no further provider credentials are needed for core review.
