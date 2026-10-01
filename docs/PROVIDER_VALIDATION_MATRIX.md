# Provider Validation Matrix — NTK API Tester v11

## V12 Groq live evidence — 2026-09-30

Groq lightweight authentication/discovery and one Full Test passed through the real UI/backend/SQLite path. Eleven models were discovered; `openai/gpt-oss-20b` returned `NTK LIVE OK`; one observed usage row and matching generation history were verified before normal local key deletion. Published pricing remains independent of account access/billing. See `LIVE_TEST_RESULTS_GROQ.md` for defects, quota, cleanup and evidence boundaries. No other provider was tested live in V12. Historical no-live statements below describe the V11 baseline.

**Date:** September 29, 2026
**Version:** 11.0.0
**Status:** 7 contract-verified providers; all others truthfully classified as unverified / requires-configuration / catalog-only. V11 adds credential-endpoint security (loopback binding, strict CORS, fixed-endpoint baseUrl protection, support-level gating).

---

## Overview

This document maps each of the 7 providers validated by mocked/contract tests to their adapter implementation and support level. The adapter layer uses 5 adapter classes: `OpenAICompatibleAdapter`, `AnthropicAdapter`, `GroqAdapter`, `OpenCodeZenAdapter`, and `OpenRouterAdapter`.

The adapter factory (`packages/server/src/providers/adapter-factory.ts`) routes each provider to the correct adapter based on its `providerId`. The single static provider catalog is the shared `PROVIDER_REGISTRY` (`packages/shared/src/providers/registry.ts`); the client renders it via `GET /api/providers` — there is no duplicate client-side catalog.

**No provider was LIVE-tested with real credentials in v10.** All provider verification below is IMPLEMENTED + MOCK/CONTRACT TESTED.

---

## Validation Matrix

| Provider                     | Adapter Type          | Auth Test | Model List                  | Model Test              | Quota                    | Support Level              |
|------------------------------|-----------------------|-----------|-----------------------------|-------------------------|--------------------------|----------------------------|
| **OpenAI**                   | OpenAI Compatible     | ✓         | ✓                           | ✓                       | ✓ Headers                | openai_compatible_verified |
| **Google Gemini**            | OpenAI Compatible     | ✓         | ✓ (via /v1beta/openai)      | ✓                       | —                        | openai_compatible_verified |
| **Anthropic**                | Native Anthropic      | ✓         | ✓ Paginated GET /v1/models  | ✓                       | —                        | native_adapter             |
| **OpenRouter**               | Dedicated OpenRouter  | ✓         | ✓ + architecture metadata   | ✓                       | ✓ Headers + GET /key     | native_adapter             |
| **Groq**                     | Groq Extended         | ✓         | ✓                           | ✓                       | ✓ x-ratelimit + duration parser | native_adapter      |
| **OpenCode Zen**             | True Multi-Protocol   | ✓         | ✓ + verified metadata       | ✓ (responses/messages/chat_completions) | —        | native_adapter             |
| **Custom OpenAI-Compatible** | OpenAI Compatible     | ✓         | ✓                           | ✓                       | ✓ Headers                | openai_compatible_verified |

### Support Level Definitions (truthful classification)

- **openai_compatible_verified** — Uses `OpenAICompatibleAdapter` with a config verified by contract tests.
- **native_adapter** — Dedicated adapter class implementing the `ProviderAdapter` interface.
- **unverified_openai_compatible** — Routes through the generic OpenAI-compatible adapter but has NOT been verified by any test (xAI, Cerebras, NVIDIA, Mistral, DeepSeek, Together, Fireworks, DeepInfra, Hugging Face, Perplexity, Moonshot, Z.ai, SiliconFlow). Invariant (enforced by tests): every provider with this level MUST have `isOpenAICompatible: true`. Cohere and Alibaba are NOT OpenAI-compatible and were reclassified to `requires_configuration` in v11.
- **requires_configuration** — Cannot be used without deployment-specific setup or a protocol implementation that does not exist yet (Azure OpenAI — implemented with a validated deployment URL; AWS Bedrock, Google Vertex, Cohere, Alibaba — no adapter, credentials never sent).
- **catalog_only** — Listed for browsing only (Cloudflare Workers AI, Replicate, Custom Provider).

---

## Capability Semantics (tri-state)

All adapters normalize capabilities as:

- `true` — verified supported (provider metadata proves it)
- `false` — verified unsupported (provider metadata proves it)
- `null` — unknown (metadata absent)

Notable rules:

- The generic OpenAI-compatible adapter does not assume every listed model is text/chat-capable: `supportsText` is null unless provider metadata proves it.
- OpenRouter capabilities come from `architecture.input_modalities` / `output_modalities` / `supported_parameters` when present, otherwise null. Catalog pricing never implies access: models are `listed_not_verified` until a successful authenticated generation marks them `verified_generation`.
- Anthropic capabilities come from the current Models API `capabilities.<feature>.supported` objects (`image_input`, `structured_outputs`, ...). The documented capability set has no `tools` entry, so `supportsTools` stays null rather than being inferred from names.
- OpenCode Zen capabilities come only from verified hard-coded metadata (`packages/server/src/providers/zen-model-metadata.ts`, verified against https://opencode.ai/docs/zen on 2026-09-22). Unknown Zen models normalize to protocol `unknown` and pricing `unknown` — never guessed.

---

## OpenCode Zen Protocol Notes

Verified against the official docs (2026-09-22):

- **qwen3.8-flash** — Messages protocol, PAID: $0.15 input / $0.47 output per 1M tokens.
- **mimo-v2.6-flash-free** — Chat Completions, free.
- Other documented free models verified: big-pickle, mimo-v2.5-free, ling-3.0-flash-fin-free, nemotron-3-ultra-free, nemotron-3.5-lightning-free, muse-spark-1.3-contributor-free (Responses), jev-1.13-free (SystemOne).
- **Gemini models** are served over a Google-style endpoint — classified `google` protocol; the generic Test Model cannot represent that request shape.
- **SystemOne (Jev)** models evaluate a state against typed questions (`model`/`state`/`questions` at `/zen/v1/systemone`). They are structured-decision models, not text chat models. NTK lists them, shows the `systemone` protocol, and disables generic Test Model for them (server-side guard + client explanation) instead of sending an invalid request.

---

## V11 Security Closure

The v11 security work closed the two live-readiness blockers plus truthfulness defects:

1. **Anthropic exact URLs** — the factory now supplies the bare origin (`https://api.anthropic.com`); the adapter owns the `/v1` prefix. User-supplied Anthropic bases are normalized so a trailing `/v1` can never produce `/v1/v1`. Exact-URL contract tests run through the factory path.
2. **Loopback-only binding** — the server binds `127.0.0.1` by default (`NTK_BIND_HOST` opts into more, with a startup warning). The startup log states the actual bound host.
3. **Strict CORS** — `cors()` (all origins) was replaced with a local allowlist (Vite dev 5173 + preview 4173, localhost and 127.0.0.1; extendable via `NTK_ALLOWED_ORIGINS`, no wildcard). Unapproved origins receive 403 and no CORS permission.
4. **Credential endpoint control** (`packages/server/src/providers/endpoint-policy.ts`) — fixed-endpoint providers (OpenAI, Google Gemini, Anthropic, OpenRouter, Groq, OpenCode Zen) always use their canonical endpoint; stored/submitted base URLs are rejected at the API and ignored at the adapter. Only `custom-openai` (required) and `azure-openai` accept a validated user URL: https for remote, http only for loopback, dangerous schemes rejected. `NTK_ALLOW_BASEURL_OVERRIDE=1` is an explicit, warned developer escape hatch.
5. **Support-level gating** — `createAdapter()` refuses catalog_only providers ("Provider protocol is not implemented"), refuses requires_configuration providers without an implementation, and never lets an `isOpenAICompatible: false` provider fall through to the OpenAI-compatible adapter.
6. **Safe full-test model selection** — `selectGenerationTokenModel()` only picks models whose endpoint protocol the generic tester can drive (chat_completions / responses / messages). When none qualifies (e.g. a Zen key exposing only systemone/google/unknown models), generation is `SKIPPED — no generically testable model` and the key is NOT marked invalid; auth/models/quota still succeed.
7. **App factory** — `createApp()` builds the Express app without a listener so security middleware and routes are integration-testable via supertest; `startServer()` owns the loopback binding.

---

## Error Sanitization

Provider error paths never expose or persist raw response bodies, API keys, or Authorization headers. `sanitizeProviderErrorDetail` / `providerHttpErrorMessage` (`@ntk/shared`) reduce bodies to a short, redacted, bounded detail. Covered by `error-sanitization.test.ts` including secret-redaction assertions.

---

## Test Coverage (v10, non-overlapping suites)

| Suite | Command | Tests | Key Files |
|-------|---------|-------|-----------|
| Shared | `npm run test:shared` | 21 | `packages/shared/src/__tests__/classification.test.ts` (imports the real production functions) |
| Server unit / contract | `npm run test:unit` | 145 | `adapter-factory`, `anthropic-adapter`, `anthropic-models-contract`, `groq-quota`, `openrouter-normalizer`, `pricing`, `model-selection`, `error-sanitization`, `zen-metadata` |
| REAL SQLite integration | `npm run test:integration` | 20 | `integration/persistence.test.ts`, `integration/compare-runtime.test.ts` — real Express + real Drizzle + in-memory SQLite via the production connection module; only external providers mocked |
| Production migration | `npm run test:migration` | 23 | `migration/fresh-db.test.ts`, `migration/legacy-upgrade.test.ts`, `migration/fail-loudly.test.ts` — all execute the real `migrateDatabase()` |
| Responsive | `npm run test:responsive` | 304 | `tests/responsive.spec.ts` (Playwright) |

**Unique total: 513 tests.** Each physical test runs in exactly one category.

---

## Known Limitations

1. **No live provider testing.** No real credentials were used; verification is mock/contract-based. LIVE provider calls remain SKIPPED — credential not provided.
2. **No streaming support.** All adapters use non-streaming POST requests (30s timeout).
3. **Single generic test prompt.** Model tests use a free-text prompt; tool use, vision, and structured output are not exercised by generation.
4. **No retry logic in adapters.** Rate-limited requests are reported, not retried.
5. **Google Gemini routes through the OpenAI-compatibility layer** (`/v1beta/openai`); Gemini-native features are not exercised.
6. **Zen `google`/`systemone` protocols cannot be generically tested** (generic Test Model disabled with an explanation).
7. **Anthropic pricing is not fetched** (Models API does not return pricing); estimated cost for Anthropic models is null.

---

## Adapter Class Hierarchy

```
ProviderAdapter (interface)
├── OpenAICompatibleAdapter
│   ├── GroqAdapter (x-ratelimit parsing + duration parser)
│   └── OpenRouterAdapter (referer/title headers, GET /key data, architecture metadata)
├── AnthropicAdapter (x-api-key, /v1/models pagination, capabilities.<feature>.supported)
└── OpenCodeZenAdapter (responses / messages / chat_completions; google+systemone listed but not generically testable)
```
