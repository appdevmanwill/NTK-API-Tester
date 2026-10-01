# V12 — Controlled Groq Live Validation

**Date:** 2026-09-30, Africa/Lagos (UTC+1). **Live outcome: VERIFIED / PASS.**

Only Groq was tested live. Real browser UI → NTK backend → in-memory credential decryption → canonical Groq endpoint → normalization → SQLite → UI. No direct provider curl, Full Test All, other live provider, deployment, or remote credential revocation.

## Credential boundary

Friendly label: **V12 Groq Live Test**. The user supplied a dedicated demo key in chat, was advised to rotate it, then explicitly instructed continuing with it and accepted revocation responsibility. This superseded the initial manual-entry requirement. The agent entered it through the application's password field and used **Save & Test**; it was not manual human entry.

No raw credential is reproduced here or echoed in tool results, source, shell commands/history, project logs, fixtures, reports, or screenshots. Chat and the credential-entry tool input remain a known exposure boundary. This report does not claim the credential was never exposed.

Save HTTP 201 and later key DTOs excluded raw/encrypted credential fields; saved UI displayed only a mask. Groq Base URL was unavailable/default. Backend listener **127.0.0.1:3001**, UI local port 5173; health HTTP 200; unapproved origin HTTP 403 without CORS permission. Browser was ephemeral Playwright Chromium with no trace/HAR/profile export or request-body logging. BrowserOS neo tools were unavailable.

## Lightweight check

Initial check **07:13:53 Lagos**: PASS, operational, NTK HTTP 200. **11 models / 11 unique IDs**, all providerId groq, persisted to real SQLite. Access remained listed_not_verified / provider_catalog. No generation: chat null, modelsTested empty, usagePersisted false, SQLite generation usage **0**.

Initial inventory had **0 free / 8 paid / 3 unknown** and null normalized token prices, exposing the defects below. Lightweight quota was null: **not exposed through the current adapter path**; no reset was invented.

Targeted lightweight retest after fixes, **07:26:11 Lagos**: PASS, **11 unique models, 0 free / 10 published-paid / 1 unknown, 0 usage records**. Speech prices use hours/characters and correctly retain null token prices.

## Exactly one Full Test

Time **07:26:47 Lagos**. **One generation request; no generation retries.**

| Assertion | Evidence |
|---|---|
| Selected/called model | openai/gpt-oss-20b, selected by the application |
| Protocol | chat_completions |
| Endpoint | POST https://api.groq.com/openai/v1/chat/completions |
| Prompt | Reply with exactly: NTK LIVE OK |
| Controls | max_completion_tokens 128; reasoning_effort low; include_reasoning false; no tools/web search |
| HTTP | NTK HTTP 200; upstream success 2xx inferred from adapter ok=true; exact upstream status not retained in DTO |
| Response / preview | **NTK LIVE OK**; success true |
| Response time | **237 ms** |
| Input / output / total tokens | **79 / 24 / 103** |
| Published token prices | USD **0.075 input / 0.30 output per million** |
| Shared estimated-cost formula | (79 × 0.075 + 24 × 0.30) / 1,000,000 = **USD 0.000013125** |
| Pricing classification | **paid**, describing published list price |
| Access / availability | **verified_generation / verified_generation** for the called model only |
| Key status | **operational** |
| Usage | Exactly **1** SQLite row, source **ntk_tester_observed**, success, matching model/tokens/cost/time |
| History | Exactly **1 generation** row, matching model, 79/24/103 tokens and cost; auth entries separate |
| Inventory | 11 rows / 11 distinct IDs after Full Test rediscovery |

GPT-OSS includes internal reasoning in its completion cap/token count. Only the tiny final answer was returned; no reasoning trace was requested, shown, or stored. List-price estimate is not an actual charge or proof of per-model free billing. Uncalled models remained listed_not_verified.

## Quota

Generation quota matched the normalized DTO and SQLite snapshot:

- Requests: **999 remaining / 1000 limit**; reset **2026-09-30T06:28:15.076Z** (07:28:15.076 Lagos).
- Tokens: **7793 remaining / 8000 limit**; reset **2026-09-30T06:26:50.228Z** (07:26:50.228 Lagos).
- Independent windows; replenishment mixed; global reset/cadence null; retry-after null.
- Decimal duration contract coverage includes 2m59.56s, 7.66s, 12ms. Invalid/missing/out-of-range syntax returns null.
- Returned limits match documented Free-plan examples for this model. Subscription/billing is **NOT VERIFIED**; the single bounded generation stayed within returned limits. Quota is provider-reported, distinct from NTK-observed usage.

## Proven defects and fixes

| ID / category | Evidence | Targeted fix / retest |
|---|---|---|
| V12-01 / D normalization | Eight paid models had null normalized token prices | Dated official metadata supplies per-million pricing; non-token prices remain null; unknown IDs remain unknown. Live cost PASS. |
| V12-02 / F metadata assumption | Speech, transcription and moderation IDs labeled generic chat | Groq protocol metadata excludes these from generic selection, without adding models beyond live listing. Safe cheapest general chat selected; Full Test PASS. |
| V12-03 / H UI action | Desktop ellipsis generated no action; mobile Test/delete unwired | Existing key APIs wired to lightweight/full/delete controls, busy state, operational gate and visible feedback. Desktop/mobile action tests and real deletion PASS. |
| V12-04 / E quota persistence | Full Test collected quota before generation and ignored new headers; reproduced in SQLite regression | Generation quota retained and persisted with independent windows. Integration and live snapshot PASS. |
| V12-05 / E reset parsing | Prefix parser could turn malformed 12invalid into a timestamp | Complete duration validation, decimal/millisecond support, null for invalid syntax. Contract PASS. |

The fixes were tested before the one generation. No redesign or broad refactor.

Standalone Test Model live request **SKIPPED**: Full Test exercised the same Groq generation adapter; the separate standalone Express route's real SQLite usage/history/cost/access behavior is covered by integration/persistence.test.ts test 11. The handlers are separate implementations; this is integration evidence, not a second live UI test. Test All was not run live.

## Interface, leak scan and deletion

API Keys inspected at **1440×900** and **390×900**, no overflow. Two screenshots were captured only after the entry form closed with zero password inputs, then visually inspected. Desktop shows a saved mask; mobile no credential value. Usage/History pages loaded; History displayed the live model before cleanup. SQLite confirmed the usage source.

Normal **UI Delete** returned HTTP 200, subsequent key GET **404**. SQLite counts for the temporary key after normal cascade deletion: **key 0, models 0, usage 0, history 0, quota 0**. Sanitized evidence was saved before deletion.

Project source/log/temp/runtime-file pattern scan: **CLEAN**, with explicit pre-existing synthetic redaction-fixture exceptions. Master key files were not read. No screenshot was taken during credential entry. No raw credential was found in scanned project files. This does not erase the known chat/tool-input exposure.

Supported npm workspace runtime used **packages/server/data/**. Separate root data and its unrelated key were preserved. No database, encrypted credential, or encryption master key is included in the review artifact.

**V13 clarification:** local development and testing continue. The user controls when temporary keys are revoked; credential cleanup will be reviewed at deployment readiness. Remote revocation was not performed or verified.

## Official sources reviewed 2026-09-30

- [Compatibility](https://console.groq.com/docs/openai): canonical base URL.
- [Models](https://console.groq.com/docs/models): active listing, pricing, model purpose.
- [GPT-OSS 20B](https://console.groq.com/docs/model/openai/gpt-oss-20b): model pricing and capabilities.
- [API reference](https://console.groq.com/docs/api-reference): chat endpoint, completion cap, reasoning controls.
- [Rate limits](https://console.groq.com/docs/rate-limits): request RPD versus token TPM, decimal reset durations, retry-after on 429.

## Regression and archive

Preflight: typecheck/build PASS; shared **21**, unit **205**, integration **46**, migration **23**, all exit 0. Fix checks: typecheck PASS; unit **209**, integration **47**, action UI **2**, all exit 0.

Final complete workspace evidence: **VERIFY_RESULTS.txt**. Exact immutable ZIP hash and fresh-extraction npm ci / npm run verify outcomes: companion **ZIP_VERIFICATION_V12.txt**, produced after packaging. Read that companion for final extraction status; this report does not anticipate an unperformed archive check.
