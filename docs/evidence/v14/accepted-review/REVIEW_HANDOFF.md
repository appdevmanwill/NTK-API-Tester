# V14 — Controlled OpenRouter validation — PARTIAL

The request was to validate OpenRouter only, locally, keeping account/key tier, catalog pricing, credential access, provider-reported monetary usage and NTK-observed generation usage separate. Authentication, model discovery and sanitized before/after current-key snapshots passed. The single guarded free-model generation returned HTTP 429 in 745 ms. Successful live generation, returned model, tokens, provider cost comparison and access promotion remain NOT VERIFIED. Passing offline checks or ZIP proof does not make V14 fully accepted.

## Verified local outcomes

- User-authorized agent UI password entry, Save Only, then one Lightweight Test; this was not human manual entry. Canonical non-editable OpenRouter endpoint; saved key status operational.
- Inventory: 464 unique models, 20 free, 438 paid, 6 unknown prices. is_free_tier=true is key metadata, not proof that every model is free or accessible.
- Selected from that catalog: google/gemma-4-26b-a4b-it:free. Normal Test Model path, exact tiny prompt, 32-token cap, zero-price routing constraints, disabled reasoning/plugins/provider fallbacks; no tools, web, images, audio or fallback model list.
- Generation: HTTP 429; no response text, returned model, tokens or provider-reported response cost. NTK estimated cost 0 reflects zero catalog prices, not an observed billed charge. Rate-limit source (platform versus upstream) is not known from retained evidence.
- Persistence: one auth pass, one generation fail, two sanitized provider_key_data snapshots, zero observed usage rows. All 464 models remain listed_not_verified/provider_catalog. Daily free counter stayed 50 limit / 50 remaining / 0 used; monetary and BYOK usage stayed 0.
- Additional live generation requests: 0. No paid inference, other-provider live test, Compare or Full Test All.

## Bounded fixes

Shared current-key type and strict adapter/persistence allowlist retain documented tier/cap/usage/BYOK/provisioning/expiry/daily-counter metadata while discarding labels, identifiers, unknown fields and deprecated rate_limit. One cached /key read serves auth/quota/metadata. Monetary cap cadence stays separate from the documented daily request reset; absent counters stay unknown.
Complete per-token catalog prices are parsed strictly and converted to per-million independently of tier or model ID. Incomplete prices stay unknown, including :free suffixes. Catalog deduplication, text output and current top_provider completion limits are normalized.
Returned model and provider response cost remain optional fields and separate nullable columns in api_tests/usage_records alongside independent estimatedCost. Four additive columns preserve old rows. Standalone Test Model persists the single post-generation sanitized snapshot and quota. Single/batch recorders preserve zero token values and null OpenRouter estimates for unknown pricing.
Two final persistence defects were reproduced offline in real SQLite and fixed: legacy startup backfill overwrote current OpenRouter incomplete positive pricing as paid; the response returned unknown cost while the usage recorder persisted a partial zero estimate. Startup backfill now preserves current OpenRouter catalog unknowns while still upgrading legacy rows, and single/batch estimates agree with the unknown response.
The client labels provider usage/cost and NTK observations/estimates separately, uses the controlled tiny zero-cost path for free OpenRouter model tests, reloads local model rows after success, and calls catalog pricing pricing rather than account tier.
Changed source: 23 files across shared types/utils, database schema/migration, provider interfaces/base hook/OpenRouter adapter, key/model routes, snapshot/usage services, client API/key/model pages and tests. No dependency change, broad refactor, UI redesign or infrastructure mutation.

## Checks and evidence

Pre-edit six-gate baseline: PASS. Final individual typecheck/build/shared/unit/integration/migration/responsive commands and separate npm run verify: all exit 0. Shared 21; unit 219; real SQLite integration 53; migration 25; responsive 306; 624 tests per full pass. OpenRouter integration mocks only provider HTTP and runs production adapters/routes/migrations/SQLite. Offline successful generation/promotion fixtures do not claim live success.
Runtime npm audit --omit=dev: exit 0, zero vulnerabilities; lockfile unchanged from accepted V13. Deferred development-tool findings remain in DEPENDENCY_SECURITY_V13.md.
Live failure UI was inspected at desktop 1280x900 and mobile 390x844, with no horizontal mobile overflow. Redacted images are in docs/evidence/v14. Clearly labeled offline UI fixtures additionally verify differing provider/estimated costs and the corrected catalog-pricing footer; those synthetic values do not prove live generation. Physical devices/Safari, successful live generation and deployment are not verified.
LIVE_TEST_RESULTS_OPENROUTER.md contains official source links, sanitized snapshots, the request sequence, defects and restrictions. VERIFY_RESULTS.txt contains full final gate logs. docs/OPENROUTER_V14_CONTRACT.md describes contract boundaries. Historical Groq live evidence and V13 dependency-security evidence are included as dated prior results.

## Privacy, preservation and cost

Source and scoped runtime scans are CLEAN. No actual credential, encrypted key, master key, database, environment file, browser storage or raw-key image belongs in the review archive. Provider key usage remains in append-only snapshots and never enters observed usage totals.
The local key is retained for ongoing development. The user owns account-side deletion of temporary keys after all testing/development; cleanup is revisited at deployment preparation. No revocation, release, deployment, push/merge or production change occurred. Unrelated keys/data are preserved.
No Git checkout exists. The excluded pre-edit baseline source copy in .agent-work/v14 preserves source/manifests/reports for rollback. Additive nullable columns can remain when restoring old source; do not remove runtime data or the local encryption master as a source rollback.

## Review archive and remaining acceptance

NTK-API-Tester-Core-Review-v14-openrouter-live.zip is generated by make-v14-zip.ps1 using a scanned source allowlist. It includes source, manifests/lock, tests/migration, docs, sanitized live reports, VERIFY_RESULTS.txt and this handoff. Runtime/dependency/build/secret/browser/Git/agent/test-report directories are excluded.
Exact ZIP proof is generated after this handoff and packaging in adjacent ZIP_VERIFICATION_V14.txt: immutable SHA-256, fresh extraction, npm ci, full npm run verify and runtime-only audit. Use the matching proof with the archive; it intentionally stays external.
Ready for source review when exact archive proof passes; not full V14 live acceptance or deployment readiness. A later user-authorized free generation after the rate-limit restriction clears is needed to verify the remaining live response/model/tokens/cost/access criteria. No extra live request is implied by offline passing tests.
