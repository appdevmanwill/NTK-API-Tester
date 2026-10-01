# V14 controlled OpenRouter live validation

Validation: 2026-09-30. Lightweight started 2026-09-30T09:37:32.202Z; generation history 2026-09-30T09:39:25.980Z. Environment: Windows, local loopback NTK API Tester; source continues accepted V13. Overall status: **PARTIAL — provider rate limit prevented successful generation**. No deployment, paid inference, other-provider live test, or account-side key deletion occurred.

## Scope and credential handling

Friendly label: **V14 OpenRouter Live Test**. The user subsequently supplied and expressly authorized a dedicated local demo credential. The agent entered it through the normal UI password field and clicked Save Only; this was **agent UI entry, not human manual entry**. No credential was echoed, written to source/environment/fixtures, returned in API DTOs, photographed, or included in this archive. The OpenRouter base URL control was absent/non-editable. Stored base_url is null, resolved by the factory/adapter to https://openrouter.ai/api/v1. Runtime encrypted credentials and the local master key stay outside the source-only package. The local saved key remains available for development; account-side deletion belongs to the user after testing/development, with cleanup review at deployment preparation.

## Official contract checked

Official pages checked on 2026-09-30:

- [Current API key contract](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key): /api/v1/key, current scalar usage/tier/BYOK fields and deprecated rate_limit.
- [Credit and rate limits](https://openrouter.ai/docs/api_reference/limits): monetary caps are distinct from daily free-model counters. The documented daily counter is machine-readable; absent fields stay unknown. Current constants in the official Markdown are 20 requests/minute, 50/day below 10 all-time purchased credits and 1,000/day at the higher tier, with the documented one-credit threshold tolerance. These are dated documentation observations, never hard-coded app quotas. Exempt accounts/endpoints and BYOK need not be gated by that counter. Success responses need not expose rate-limit headers; generic headers on platform 429 describe the hit limit.
- [Models API](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties): catalog architecture and per-token pricing.
- [Pricing](https://openrouter.ai/pricing) and [free collection](https://openrouter.ai/collections/free-models): cross-checks only, not proof of credential access.
- [Response usage](https://openrouter.ai/docs/api_reference/overview): response model and token/cost evidence are optional provider data, separate from an NTK estimate.
- [Provider routing](https://openrouter.ai/docs/guides/routing/provider-selection): zero-price max_price constraints and disabled provider fallbacks.
- [Reasoning parameters](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens): controlled request disables/excludes reasoning.
- [Selected model page](https://openrouter.ai/google/gemma-4-26b-a4b-it:free): cross-checked after selecting from the actual authenticated catalog.

## Lightweight validation — VERIFIED / PASS

Exactly one Lightweight Test was clicked. Production flow authenticates with one GET /key and reuses the normalized adapter cache for quota/key-data persistence. Discovery sends one GET /models. No chat generation occurs during this phase. Status became operational, providerId=openrouter. Save/test DTOs contain neither plaintext nor encrypted credential.

Inventory: **464 rows / 464 distinct model IDs**. Free **20**, paid **438**, incomplete/unknown prices **6**. All 464 began listed_not_verified / provider_catalog. Account is_free_tier=true does not change paid/unknown catalog classification. OpenRouter requires both valid finite non-negative token prices; missing/incomplete/invalid prices remain unknown even for a :free suffix. Published per-token prices are multiplied by 1,000,000 for per-million DTOs. A persisted live positive-price example is aion-labs/aion-3.0 at USD 3 input / USD 6 output per million; the selected free variant persists 0/0. The raw discovery body was not retained; the per-token conversion is independently exercised by offline contract fixtures and checked against the current official unit definition. Non-text output protocols are excluded from generic text testing.

BEFORE persisted provider metadata:

```json
{
  "is_free_tier": true,
  "is_management_key": false,
  "is_provisioning_key": false,
  "include_byok_in_limit": false,
  "limit": null,
  "limit_remaining": null,
  "usage": 0,
  "usage_daily": 0,
  "usage_weekly": 0,
  "usage_monthly": 0,
  "byok_usage": 0,
  "byok_usage_daily": 0,
  "byok_usage_weekly": 0,
  "byok_usage_monthly": 0,
  "limit_reset": null,
  "expires_at": null,
  "free_model_daily_requests": {
    "limit": 50,
    "remaining": 50,
    "used": 0
  }
}
```

One sanitized provider_key_data snapshot belonged to the correct key/provider. One auth history record; **zero usage_records**. Deprecated rate_limit is excluded and never used as usable quota. The exact daily counter above came from the live response, not plan-number inference. The corresponding request reset is the documented next UTC midnight; monetary cap cadence remains separately null.

## Single generation — PARTIAL / provider restriction

Selected from live inventory: **google/gemma-4-26b-a4b-it:free**. Token prices: input 0/output 0 per million. Text input/output available, chat_completions protocol, no audio/image output requested. Access before: listed_not_verified. Specific model, no random router or fallback model list.

Normal **Test Model UI → production /api/models/key/:keyId/test/:modelId → adapter** path. Prompt: Reply with exactly: NTK OPENROUTER OK. max_tokens=32. No tools, web plugins, images, audio, or large context. Request has reasoning.enabled=false, reasoning.exclude=true, plugins=[], provider.max_price={prompt:0,completion:0,request:0}, allow_fallbacks=false. The server rejects paid/unknown/unsupported models before a zeroCostOnly request; provider-side zero-price routing remains a second guard against catalog changes.

Actual result: **HTTP 429**, normalized rate_limited, retryable=true; latency **745 ms**. No success text, returned model ID, input/output/total tokens, or provider-reported response cost was exposed by this rejected request. Expected text therefore **NOT VERIFIED**. NTK returned/persisted estimatedCost=0 from known zero catalog token prices; this is a price-based estimate, **not an observed billed charge**. Provider-reported charge is unknown/not exposed. No observation was manufactured from missing tokens.

Access after: **listed_not_verified / provider_catalog**, including the selected model and the other 463 models. No verified_generation promotion occurred. **NTK-observed usage count remains 0**. One failed generation history row persisted with the normalized HTTP 429 message and 745 ms latency. Successful generation/tokens/cost comparison/selective promotion remain **NOT VERIFIED LIVE**; their production behavior is covered by offline HTTP-mocked, real SQLite regressions.

Classification: **J — rate-limit restriction**. Evidence does not identify whether the platform or upstream provider imposed the limit; no raw error body or private identifiers are retained. This is not evidence of a bad credential or a proven application generation defect. No repeat generation, paid request, Compare, Full Test All, or another provider test was run.

## Post-generation current-key read — VERIFIED / PASS

The standalone model route calls GET /key once after the generation attempt through getQuota, then persists the same cached sanitized data. No additional discovery/auth test was run.

AFTER persisted provider metadata:

```json
{
  "is_free_tier": true,
  "is_management_key": false,
  "is_provisioning_key": false,
  "include_byok_in_limit": false,
  "limit": null,
  "limit_remaining": null,
  "usage": 0,
  "usage_daily": 0,
  "usage_weekly": 0,
  "usage_monthly": 0,
  "byok_usage": 0,
  "byok_usage_daily": 0,
  "byok_usage_weekly": 0,
  "byok_usage_monthly": 0,
  "limit_reset": null,
  "expires_at": null,
  "free_model_daily_requests": {
    "limit": 50,
    "remaining": 50,
    "used": 0
  }
}
```

| Field | Before | After |
| --- | ---: | ---: |
| usage | 0 | 0 |
| usage_daily | 0 | 0 |
| usage_weekly | 0 | 0 |
| usage_monthly | 0 | 0 |
| limit | null | null |
| limit_remaining | null | null |
| limit_reset | null | null |
| byok_usage / daily / weekly / monthly | all 0 | all 0 |
| free_model_daily_requests.limit | 50 | 50 |
| free_model_daily_requests.used | 0 | 0 |
| free_model_daily_requests.remaining | 50 | 50 |

Unchanged monetary usage is legitimate for this rejected zero-price attempt. It is not a reason to force an extra paid call. Provider metadata remains append-only in the existing provider_key_data table (two sanitized rows). Historical provider usage never enters NTK-observed usage_records. Actual quota counter is kept separate from all-time/daily/weekly/monthly monetary values.

Not exposed: successful generation model/tokens/cost, exact per-minute remaining budget, and account credit balance. Identifiers, token-like provider labels and deprecated rate_limit are intentionally discarded; omission from sanitized snapshots does not assert that the raw provider omitted them.

## Defects and bounded fixes

Pre-live audit found B/E/G contract/persistence gaps: missing BYOK/provisioning fields, uncontrolled raw metadata persistence, deprecated rate_limit.requests used as quota, monetary cadence conflated with request reset, redundant generic auth catalog fetch, and discarded returned model/response cost. D pricing defects: suffix could imply free without complete prices; partial prices could create an estimate for unknown OpenRouter pricing. C capability mismatch: maximum completion tokens read from an old field and text output not considered. G startup migration edge case was reproduced offline: legacy backfill changed a current OpenRouter incomplete positive-price catalog row from unknown to paid after restart. The six live unknown-price models all have null/null prices and are unaffected. The backfill now skips current OpenRouter catalog rows while preserving legacy upgrades. H UI label called catalog pricing a tier, and result view did not separate provider cost/usage from NTK data.

Fixes: shared strict allowlist at adapter and persistence boundaries; documented daily counter only; cached /key auth; strict catalog price parsing/deduplication; current modality/top_provider metadata; optional model/cost fields with four additive nullable SQLite columns; sanitized post-generation snapshot persistence; zero-cost request guards; zero token values preserved by usage recorder; source-labeled result details and pricing footer. Accepted generic/non-OpenRouter behavior is preserved through optional hooks/options. No dependency or architecture rewrite. An additional G persistence defect was reproduced offline: an unknown-price response correctly returned null but usage_records stored a partial zero estimate. Both single and batch usage recorders now retain null for unknown OpenRouter pricing; a real SQLite regression checks response and observation consistency. No extra live request was made.

Offline regressions: 10 OpenRouter provider contract tests, 6 real production adapter/router/SQLite integration cases (only HTTP mocked), plus legacy additive/idempotence and startup pricing-preservation migration cases. Tests prove a mocked successful free generation stores one observation/history and promotes only that model; differing response and estimated costs remain distinct; 429 stores history/snapshot without observation or promotion. Tests are offline and do not claim live success.

Additional live generation requests: **0**. Total controlled production upstream sequence: GET /key, GET /models, POST /chat/completions, GET /key. No targeted live retest was justified by the 429. Regression and clean archive proof are recorded in VERIFY_RESULTS.txt and REVIEW_HANDOFF.md.

## Privacy, UI and preservation evidence

Scoped read-only SQLite projections verified only this key's model/metadata/usage/history rows. provider_key_data has no credential-like pattern or unnecessary identifier; correctly bound snapshots=2, unique models=464, observed usage=0, auth history=1, failed generation history=1. Runtime database/master key are not read into reports or packaged. Source scans report counts/paths only and no values.

Desktop 1280x900 and mobile 390x844 result pages were inspected. The 429 message and source-labeled costs are visible; mobile has no horizontal overflow. Screenshot masks hide the saved masked credential; no password entry screenshot exists. Evidence: docs/evidence/v14/openrouter-result-desktop.png and openrouter-result-mobile.png. These show the live 429 outcome. The corrected catalog-pricing footer and distinct response/estimated-cost labels were subsequently verified with a clearly labeled offline UI fixture, with all app API calls mocked. The fixture deliberately displayed provider response cost USD 0.001 versus NTK estimate USD 0 and separate historical provider usage USD 17; these are synthetic values, not live evidence or charges. Desktop/mobile fixture images are offline-result-desktop.png and offline-result-mobile.png in docs/evidence/v14. The production regression browser suite also passed. Physical devices/Safari and deployment are not verified.

No Git checkout exists. A fresh source-only pre-edit baseline is retained in excluded .agent-work/v14. Review archive excludes all runtime data, keys, environment files, browser storage, node_modules, dist and generated test reports. The test-only synthetic fixtures never contain the live key.

## Acceptance status

VERIFIED: authentication, current-key normalization, tier/pricing/access separation, model discovery/pricing persistence, before/after sanitized key snapshots, privacy checks, truthful rate-limit handling and no false observations/access claims.

PARTIAL: V14 controlled live validation. **NOT VERIFIED LIVE:** successful tiny generation, actual returned model/tokens/provider cost and successful selective access promotion. A later user-authorized free generation after the provider restriction clears is required to close those live acceptance criteria. No further live request is implied by this archive or its offline passing tests.
