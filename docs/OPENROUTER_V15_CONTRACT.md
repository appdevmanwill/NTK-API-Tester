# V15 OpenRouter generation closure

V14 remains accepted as truthful PARTIAL evidence. `LIVE_TEST_RESULTS_OPENROUTER.md` and `OPENROUTER_V14_CONTRACT.md` describe that dated result; V15 changes only the provider fallback and immediate-window diagnostics described here. No dependency, schema, provider, or application redesign is involved.

## Single-model, zero-price routing

Current official [provider routing documentation](https://openrouter.ai/docs/guides/routing/provider-selection), checked 2026-09-30, documents `allow_fallbacks` (default true) for backup providers of the selected model. It also documents `max_price.prompt`, `completion`, and `request`. Controlled OpenRouter requests explicitly enable `allow_fallbacks: true` and retain all three zero caps. The request uses one `model` ID and never sends a `models` array. [Model fallback](https://openrouter.ai/docs/guides/routing/model-fallbacks) is a separate feature and is not enabled.

The production model route still rejects paid, unknown-price, non-text and incompatible protocol targets before any controlled generation. Catalog prices must be complete and zero for input/output, with no positive per-request charge, to classify as free. The endpoint ceiling additionally constrains providers if routing or prices change. Reasoning output and plugins remain disabled; the V15 live prompt is tiny and text-only.

## Distinct rate windows

[Current rate-limit documentation](https://openrouter.ai/docs/api_reference/limits) distinguishes the daily free counter on `/key` from response-window headers. A daily allowance does not prove immediate availability.

The adapter strictly accepts non-negative safe-integer values only for seven allowlisted response headers: the generic and request-suffixed limit/remaining/reset names, plus `retry-after`. Other headers and provider error bodies are never persisted in diagnostics. A valid immediate header takes precedence as a whole window; missing values are not filled from the daily counter. A headerless 429 has unknown immediate limit, remaining and reset. The independent `free_model_daily_requests` counter remains intact in the sanitized provider-key snapshot.

Reset conversion accepts explicit Unix timestamps in seconds or milliseconds. Ambiguous small numbers, absent reset headers, and Retry-After alone do not manufacture a reset time. Numeric Retry-After remains a separate delay. No date-form Retry-After or undocumented header syntax is inferred. Reusing an adapter clears old generation headers/status before a new request.

## Safe persistence

Failed OpenRouter generation carries a typed allowlist of HTTP status, normalized error code, retryable flag, numeric headers, optional reset/delay and latency. Existing `api_tests.technical_detail` stores that structured diagnostic JSON; `rate_limit_headers` stores only the numeric allowlist. Existing quota snapshots store the immediate window while provider-key snapshots retain daily and monetary data independently. No schema migration is required.

Tokenless failures create history and metadata snapshots without observed usage or access promotion. Successful generation behavior, actual returned model and cost separation retain the accepted V14 contract. Offline HTTP-mocked tests exercise production adapters, Express routes and real SQLite, including selective promotion, hard price caps, local paid/unknown rejection, 429 header precedence, missing headers and safe diagnostics.

V15 made one normal UI generation attempt using the retained key and a current free model. It returned HTTP 429; the outcome is **DEFERRED BY PROVIDER RATE LIMIT**. No further retry is implied by passing offline or archive checks. See `LIVE_TEST_RESULTS_OPENROUTER_V15.md`.
