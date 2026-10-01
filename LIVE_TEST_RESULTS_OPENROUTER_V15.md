# V15 — OpenRouter live generation closure

**OPENROUTER LIVE GENERATION = DEFERRED BY PROVIDER RATE LIMIT.**

Date: 2026-09-30 (Africa/Lagos). V14 remains an accepted, truthful PARTIAL validation: authentication/discovery/metadata/persistence passed, but its single generation returned HTTP 429. This report does not rewrite V14 as successful.

## Scope and preservation — VERIFIED

V15 retained the saved **V14 OpenRouter Live Test** key. The normal local application decrypted it internally through its existing adapter path. No re-entry, rotation, display, shell copy, source insertion or credential screenshot was used. Account revocation remains user-owned and deferred to deployment cleanup.

There is no Git checkout; `git status --short` reports that fact, so no Git diff is claimed. A source-only pre-edit checkpoint is retained in excluded `.agent-work/v15`. Accepted V14 reports, contract, images, previous verification logs and historical exact-ZIP proof are preserved. The V14 ZIP itself was not present at V15 discovery. No runtime database/master-key backup was copied into source or archives. No other provider was tested live, and no paid inference was requested.

Fast pre-edit gates: typecheck, build, shared 21, unit 219, real SQLite integration 53, migration 25 — all exit 0. Final V15 regression and exact ZIP proof are recorded separately in `VERIFY_RESULTS.txt`, `REVIEW_HANDOFF.md` and the adjacent `ZIP_VERIFICATION_V15.txt`.

## Current official documentation and bounded changes — VERIFIED

Checked 2026-09-30:

- [Provider routing](https://openrouter.ai/docs/guides/routing/provider-selection) documents `allow_fallbacks` default true, backup endpoints for the selected model, and price ceilings for prompt/completion/request. V15 explicitly enables same-model provider fallback while retaining all three zero caps.
- [Model fallbacks](https://openrouter.ai/docs/guides/routing/model-fallbacks) use a separate model-ID list. V15 sends one selected `model` and no `models` list.
- [Model endpoints API](https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model) provides endpoint metadata; three current free candidates were inspected without generation.
- [Chat completion API](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion) remains the generation protocol.
- [Rate limits](https://openrouter.ai/docs/api_reference/limits) distinguish the daily `/key` counter from immediate error headers. [Retry-After documentation](https://openrouter.ai/docs/api_reference/errors-and-debugging) explains provider-exposed retry hints.

The immediate window takes precedence without merging missing fields from daily data. A headerless 429 leaves immediate limit/remaining/reset unknown; the daily counter remains independently persisted. Only non-negative safe-integer values from known rate/retry headers are retained. Only explicit Unix reset timestamps are converted; Retry-After or an ambiguous small reset value cannot create a reset instant. Failed generation persists an allowlisted diagnostic JSON in existing history fields, not raw provider bodies, authorization headers or unnecessary identifiers. No database schema/dependency change was required.

The local paid/unknown/text/protocol guard, provider metadata allowlist, BYOK separation, unknown-cost semantics, cost/model fields, selective promotion, startup pricing preservation, loopback binding and strict CORS remain in place. Ten original OpenRouter provider contracts and six persistence cases were preserved/updated, with seven additional provider cases and two additional real-SQLite cases for V15. Only provider HTTP is mocked in those offline integration tests. An offline successful fixture is not live success.

## One lightweight/catalog check — VERIFIED / PASS

Normal API Keys UI → **Lightweight Test**, at `2026-09-30T12:09:45.908Z` (13:09:45 WAT). One current-key request and one authenticated model-catalog request, with no generation. Saved key remained operational. Inventory: **464 unique models; 20 free, 438 paid, 6 unknown**. All were `listed_not_verified / provider_catalog`.

Current key metadata: `is_free_tier=true`, management/provisioning/include-BYOK flags false. Monetary limit, limit_remaining, limit_reset and expiry were null. All four monetary usage and four BYOK usage fields were 0. Daily free counter: **limit 50 / remaining 50 / used 0**. The lightweight quota describes that daily allowance, with next UTC midnight reset; it does not prove immediate inference availability. One sanitized provider-key snapshot and one authentication PASS were added; no observed usage.

## Current free-model selection and endpoint evidence — VERIFIED

Selection came from the refreshed persisted catalog, not a hard-coded V14 model. Three public, unauthenticated official endpoint API reads at approximately `2026-09-30T12:11:01Z` returned HTTP 200. No credential was read or supplied for these public reads. The web reader could not access the colon-containing API paths; direct public HTTP returned the actual endpoint data.

| Candidate | Endpoint count | Token prices | Reported uptime_last_30m | Text output / max_tokens |
| --- | ---: | --- | ---: | --- |
| poolside/laguna-xs-2.1:free | 1 | prompt 0 / completion 0 | 99.93086761147597 | Yes / supported |
| thinkingmachines/inkling-small:free | 1 | prompt 0 / completion 0 | 99.92536199432752 | Yes / supported |
| cohere/north-mini-code:free | 1 | prompt 0 / completion 0 | 97.26679712981084 | Yes / supported |

Selected **poolside/laguna-xs-2.1:free**: text input/output, persisted `pricingClassification=free`, input/output prices exactly 0, chat_completions protocol. Its endpoint reports Poolside, zero prompt/completion prices, supported max_tokens/reasoning parameters, 262144 context and 32768 max completion tokens. Numeric endpoint status was 0; no undocumented interpretation of that code is made. Latency/throughput fields were null. Per-request price was absent; the documented provider-side request-price ceiling remained 0. The [official model page](https://openrouter.ai/poolside/laguna-xs-2.1:free) also lists its free text endpoint. Published availability is not proof of this key's access. One endpoint currently listed means live multi-endpoint failover execution cannot be demonstrated here; permission for eligible same-model failover is tested offline.

## Cooldown and exactly one generation — 429 DEFERRED

V14's prior generation occurred at `2026-09-30T09:39:25.980Z`. V15 started at `2026-09-30T12:12:12.428Z` (13:12:12 WAT), over 2.5 hours later. Existing V14 retained evidence provided no actionable retry-after. No repeated polling or rapid retry was used.

Normal **Models UI → Test Model → production route → OpenRouter adapter**. Local application request:

```json
{
  "prompt": "Reply with exactly: NTK OPENROUTER OK",
  "maxTokens": 32,
  "zeroCostOnly": true
}
```

Production routing configuration:

```json
{
  "model": "poolside/laguna-xs-2.1:free",
  "max_tokens": 32,
  "reasoning": { "enabled": false, "exclude": true },
  "plugins": [],
  "provider": {
    "max_price": { "prompt": 0, "completion": 0, "request": 0 },
    "allow_fallbacks": true
  }
}
```

No model list, tools, web search, images or audio. Local input/output/capability guards passed before submission. The production request body is covered by adapter/route tests; authorization headers and raw upstream traffic were not captured.

Actual upstream result: **HTTP 429**, error code **rate_limited**, retryable **true**, latency **838 ms**. The local application returned HTTP 200 containing this failed-test result; that envelope does not imply upstream success.

| Result field | Actual V15 evidence |
| --- | --- |
| Response | Not exposed; expected minimal text NOT VERIFIED |
| Actual returned model | null / not exposed |
| Input / output / total tokens | null / null / null |
| Provider-reported response cost | null / not exposed |
| NTK estimated cost | 0 from known zero catalog prices; not an observed billed charge |
| Retry-after | null / not exposed |
| Immediate request limit / remaining | null / null |
| Immediate reset | null; no fabricated midnight or retry-derived reset |
| Safe numeric rate-limit headers | empty object |
| Access before / after | listed_not_verified / provider_catalog |
| Other 463 models | listed_not_verified / provider_catalog |
| Observed usage delta | 0 |
| Generation history delta | 1 FAIL |

Retained diagnostic data:

```json
{
  "httpStatus": 429,
  "errorCode": "rate_limited",
  "retryable": true,
  "retryAfterSeconds": null,
  "rateLimitHeaders": {},
  "requestResetAt": null,
  "responseTimeMs": 838
}
```

Rate-limit source is **UNKNOWN**. The retained response does not identify OpenRouter platform versus upstream inference provider. Endpoint uptime and daily allowance cannot identify that source. **No second V15 generation or targeted live retest was made.** Application behavior was correct; another external 429 did not trigger a major development cycle.

## Post-generation key data and real SQLite — VERIFIED

The normal model route performed its single post-attempt `/key` read, then cached/persisted the sanitized metadata. Before/after monetary usage, BYOK fields, caps and daily counter were unchanged:

| Provider data | Before | After |
| --- | --- | --- |
| usage / daily / weekly / monthly | all 0 | all 0 |
| BYOK usage / daily / weekly / monthly | all 0 | all 0 |
| limit / limit_remaining / limit_reset | all null | all null |
| daily free limit / remaining / used | 50 / 50 / 0 | 50 / 50 / 0 |

Historical provider usage stays in provider_key_data, never in NTK-observed usage. Scoped read-only SQLite projections confirm: **464 unique models, no duplicates; all 464 still catalog-only; zero observed usage; four sanitized key snapshots total; four history rows total** (V14 auth PASS/generation FAIL plus V15 auth PASS/generation FAIL). V15 added two correctly bound snapshots. The final quota snapshot has null immediate request limit/remaining/reset/retry, independently of the last snapshot's daily counter. New generation history stores only the safe diagnostic JSON and empty header object. No raw credential, encrypted credential or master key was selected by evidence inspection.

## Privacy, UI and acceptance

Source and seven scoped runtime evidence-file scans are **CLEAN**; the local server log had zero credential-pattern hits. Provider snapshot scans found no credential-like pattern or unnecessary identity fields. Staged/extracted archive scan results are recorded with the final proof. Runtime databases, encryption material, environment files and browser storage are excluded from source archives.

The live result was inspected at desktop 1280x900 and mobile 390x844. The result distinguishes daily allowance from unknown immediate values; mobile horizontal overflow was false. Sanitized screenshots mask even the saved masked credential: `docs/evidence/v15/openrouter-result-desktop.png` and `openrouter-result-mobile.png`. These are actual live failure UI images, not successful generation fixtures. Physical-device/Safari/deployment verification is outside this result.

Clearly labeled **OFFLINE V15 UI FIXTURE — ALL APP HTTP MOCKED** desktop/mobile images additionally verify a synthetic immediate window of 0 remaining / 20 limit, retry-after 15 seconds, alongside daily 50/50. An offline headerless 503 fixture verifies that daily data is not mislabeled as immediate. All application HTTP was intercepted; these checks made zero live provider requests and wrote no runtime observations. The synthetic header values do not describe the actual V15 429. Results are in `docs/evidence/v15/offline-ui-check.json` and `offline-diagnostics-*.png`.

One initial fresh regression copy failed its first synthetic key save (500 instead of 201); the other 54 integration cases passed. The real encryption initializer uses a shared working-directory file path, so integration file workers are now serialized to avoid concurrent cold initialization. Production encryption was not changed. The subsequent fresh backend run passed all 55 integration cases. Final complete regression evidence follows in VERIFY_RESULTS.txt; the earlier failed run remains excluded audit evidence. Review also made the immediate UI label read only safe response headers for every failure type, so an unrelated failure cannot display daily data as an immediate window. This preserves the displayed live 429 result; no new live request was needed.

**VERIFIED:** preserved V14 baseline, bounded routing/diagnostic fixes, saved-key auth and discovery, current free endpoint selection, one guarded attempt, safe failure persistence, truthful unknown immediate values, separate daily metadata, and no false usage/promotion.

**DEFERRED BY PROVIDER RATE LIMIT:** successful live generation and therefore returned text/model/tokens/provider cost and successful live selective promotion. Passing offline regression and exact archive verification do not close these provider-dependent criteria. V15 stops with this packaged deferred result.
