# V15 — OpenRouter live generation closure — DEFERRED BY PROVIDER RATE LIMIT

V14 was accepted as truthful PARTIAL validation. V15 corrected bounded routing/diagnostics and performed exactly one further free-model attempt with the retained key. It returned HTTP 429 in 838 ms. No immediate numeric headers or Retry-After were exposed; daily allowance remained separately 50 remaining of 50, used 0. Successful live generation is deferred; passing offline/archive checks cannot establish it.

## Outcome and bounded changes

- Official routing docs checked 2026-09-30 confirm backup providers for one model and max_price prompt/completion/request. Controlled requests enable provider.allow_fallbacks=true while all three ceilings remain 0. No models array is sent.
- Immediate response windows take precedence without mixing daily values. A headerless 429 remains unknown. Typed allowlisted status/code/retryability/numeric header/reset/latency diagnostics persist in existing history columns. Daily provider metadata remains independently sanitized and append-only.
- Existing paid/unknown/text/protocol guards, BYOK separation, unknown-price/cost rules, actual model/provider cost separation, selective promotion, startup pricing fix, loopback/CORS and dependency status are retained. No schema/dependency/architecture rewrite.
- UI labels daily allowance and immediate response window separately. Desktop/mobile actual 429 screenshots are sanitized; mobile horizontal overflow was false. Physical devices/Safari/deployment not verified.
- Seven provider tests and two real-SQLite integration cases added; prior contracts retained. Integration file workers serialized after a cold clean-copy key-initialization failure; production encryption unchanged.

## Controlled live evidence

One normal Lightweight Test refreshed authenticated key/catalog metadata; 464 unique models, 20 free, 438 paid, 6 unknown. Three public free-candidate endpoint API reads made without credentials/generation. Selected poolside/laguna-xs-2.1:free: zero token prices, text/chat support, one endpoint, reported 30-minute uptime approximately 99.93%. More than 2.5 hours since V14 failure.

Normal Test Model UI submitted the exact tiny prompt with 32-token cap. Upstream 429 is normalized rate_limited/retryable. Response/model/tokens/provider cost not exposed; estimate 0 is based on catalog prices, not observed billing. Source of rate limit unknown. No repeat or targeted live retest.

Scoped real SQLite: V15 adds auth PASS, generation FAIL and two sanitized key snapshots; total four histories/four snapshots for this key. Observed usage remains 0. All 464 models remain listed_not_verified/provider_catalog. Headerless immediate quota persists null fields; daily provider data stays 50/50/0. Historical provider usage never enters observed records.

## Verification and evidence

Pre-edit six gates all exit 0. Final isolated npm ci / npm run verify / npm audit --omit=dev all exit 0. Shared 21, unit 226, real SQLite integration 55, migration 25, responsive 306: 633 checks. Integration mocks only provider HTTP; real routes/adapters/migration/SQLite remain. All source matches tested copy byte-for-byte. Runtime audit zero vulnerabilities; package-lock unchanged. Accepted development-tool findings remain documented in DEPENDENCY_SECURITY_V13.md.

LIVE_TEST_RESULTS_OPENROUTER_V15.md records current official sources, endpoint/cooldown evidence, the one attempt, missing headers, separate metadata and deferred acceptance. docs/OPENROUTER_V15_CONTRACT.md defines current bounded changes. VERIFY_RESULTS.txt contains final complete logs. Original V14 LIVE report/contract remain unchanged; dated V14 handoff/logs/proof are preserved in docs/evidence/v14/accepted-review, with V14 images retained.

## Privacy, preservation and review archive

The retained local demo key is used only through the normal app and internal adapter decryption. No agent display/re-entry/rotation/revocation or credential file/shell copy. Source/evidence/stage/extraction scans are required CLEAN. The review archive excludes runtime database/master key, .env*, node_modules/dist, browser storage, .git/.agent-work and generated test reports. No paid inference, other-provider live test, release/deployment/infrastructure/billing mutation occurred.

No Git checkout exists; the pre-edit source checkpoint in excluded .agent-work/v15 is the rollback target. Restore only changed source/configuration if needed; preserve local data and encryption material. Accepted V14 ZIP was not present, so its historical hash is not claimed as newly reverified.

NTK-API-Tester-Core-Review-v15-openrouter-closure.zip is built by make-v15-zip.ps1 using an explicit scanned source allowlist. Exact proof follows packaging in adjacent ZIP_VERIFICATION_V15.txt: matching SHA-256, fresh extraction, npm ci, full verify, zero runtime vulnerabilities and unchanged archive hash. Final handoff is written before packaging; the immutable external proof stays outside the ZIP.

Ready for ChatGPT source/evidence review only after exact proof passes. Live generation remains DEFERRED BY PROVIDER RATE LIMIT; stop without more retries. Account-side deletion of temporary keys remains the user's responsibility after development/testing, with cleanup revisited during deployment preparation.

Changed source/configuration (9 files):
- packages/shared/src/types/model-test-result.ts
- packages/server/src/providers/openai-compatible.ts
- packages/server/src/providers/openrouter-adapter.ts
- packages/server/src/providers/provider-adapter.ts
- packages/server/src/routes/models.ts
- packages/server/src/__tests__/integration/openrouter-persistence.test.ts
- packages/server/src/__tests__/openrouter-live-contract.test.ts
- packages/client/src/pages/Models.tsx
- packages/server/vitest.integration.config.ts
