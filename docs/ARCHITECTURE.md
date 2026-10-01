# Architecture

## System Overview

```
+------------------------------------------------------------------+
|                         Browser (React)                          |
|   Dashboard | API Keys | Models | Compare | Usage | Settings     |
+------------------------------------------------------------------+
                           | HTTP (localhost:5173 -> /api/*)
                           v
+------------------------------------------------------------------+
|                   Node.js Backend (Express)                      |
|                     localhost:3001                                |
|                                                                  |
|  /api/keys   /api/models   /api/providers   /api/tests           |
|  /api/compare /api/usage  /api/projects  /api/settings          |
|  /api/history                                                    |
|                                                                  |
|  +---------------------------------------------------------+    |
|  |              Provider Adapter Layer                      |    |
|  |  OpenAICompatibleAdapter (base)                          |    |
|  |    +- GroqAdapter        +- OpenRouterAdapter            |    |
|  |  AnthropicAdapter        OpenCodeZenAdapter              |    |
|  |  Adapter Factory routes providerId -> adapter            |    |
|  +---------------------------------------------------------+    |
|                                                                  |
|  +---------------------------------------------------------+    |
|  |              Security Layer                              |    |
|  |  encryptApiKey() / decryptApiKey() / maskApiKey()        |    |
|  |  AES-256-GCM | data/.encryption-key                      |    |
|  |  Provider error sanitization (@ntk/shared)               |    |
|  +---------------------------------------------------------+    |
+------------------------------------------------------------------+
                           | HTTP/REST        |
                           v                  v
              +------------------------+  +------------------------+
              |   AI Provider APIs     |  |   SQLite Database      |
              |  OpenAI, Gemini,       |  |  data/ntk-api-tester.db|
              |  Anthropic, Groq,      |  +------------------------+
              |  OpenRouter, Zen,      |
              |  25+ providers         |
              +------------------------+
```

## Package Structure

The project is a **monorepo** using npm workspaces:

```
ntk-api-tester/
|-- packages/
|   |-- shared/        # Types, provider registry, pricing + error-sanitization utils
|   |-- db/            # SQLite connection, schema, production migration
|   |-- server/        # Express API, provider adapters, encryption, services
|   |-- client/        # React frontend, pages, components
|-- data/              # Database and encryption key (excluded from review ZIP)
|-- package.json       # Root workspace config + verify script
|-- tsconfig.base.json # Shared TypeScript config
```

### packages/shared

Shared types and constants used by both server and client:

- `src/types/` — TypeScript interfaces for API keys, providers, models, tests, usage, settings
- `src/providers/registry.ts` — the single static provider catalog (`PROVIDER_REGISTRY`)
- `src/utils/provider-pricing.ts` — tri-state pricing classification, per-million normalization, the shared deterministic `calculateCost()`
- `src/utils/error-sanitization.ts` — provider error redaction (never persist raw bodies or secrets)

### packages/db

Database layer using Drizzle ORM over better-sqlite3:

- `src/connection.ts` — SQLite connection to `data/ntk-api-tester.db` (override path with `NTK_DB_PATH`, used by the real integration tests)
- `src/schema.ts` — table definitions (api_keys, provider_models, api_tests, usage_records, quota_snapshots, provider_key_data, projects, app_settings)
- `src/migrate.ts` — production migration runner (`migrateDatabase()`); fails loudly if the required unique index cannot be created
- `src/seed.ts` — seeds default application settings on first run

### packages/server

Express HTTP server running on port 3001:

- `src/index.ts` — server entry point, route mounting
- `src/routes/` — API route handlers (keys, models, providers, tests, compare, usage, projects, settings, history)
- `src/providers/` — provider adapter layer (5 adapter classes)
- `src/services/` — `model-selection.ts` (production Compare selection strategy), `usage-recorder.ts`
- `src/encryption.ts` — AES-256-GCM encryption/decryption for API keys

### packages/client

React single-page application served by Vite on port 5173:

- `src/pages/` — Dashboard, ApiKeys, Providers, Models, Compare, Usage, History, Projects, Settings
- `src/components/` — reusable UI components (Layout, StatusBadge, QuotaBar, ProviderIcon)
- `src/lib/api.ts` — typed HTTP client for backend API calls (shared DTOs from `@ntk/shared`)

---

## Data Flow: Testing an API Key

```
1. User clicks "Test" on an API key
2. Client sends POST /api/keys/:id/test  { mode: "lightweight" | "full" }
3. Server retrieves the encrypted key from SQLite
4. Server decrypts the key (AES-256-GCM)
5. Adapter Factory selects the provider adapter
6. Adapter runs:
   a) testAuthentication()  -> verifies credentials
   b) listModels()          -> discovers available models
   c) testModel()           -> (full mode only) sends test prompt
   d) getQuota()/getKeyData()-> quota/key data where supported
7. Results stored transactionally in SQLite:
   - provider_models: model inventory replaced in one transaction (rollback on failure)
   - api_keys: status, last_tested_at, free/paid/unknown model counts
   - api_tests: full test history
   - usage_records: NTK-observed usage + estimated cost (shared calculateCost)
   - quota_snapshots: quota snapshot
8. Response returned to client; UI updates
```

Lightweight mode (the Test All default) never invokes generation — enforced server-side and asserted by integration tests.

---

## Provider Adapter Pattern

Five adapter classes implement the `ProviderAdapter` interface:

- `OpenAICompatibleAdapter` — base adapter for OpenAI-style APIs (config: base URL, auth header/prefix, endpoints, extra headers). Also used (unverified) for ~15 listed OpenAI-compatible providers.
- `GroqAdapter` — extends the base with x-ratelimit header parsing and a duration parser.
- `OpenRouterAdapter` — extends the base with referer/title headers, `GET /key` account data, and architecture-metadata capability normalization.
- `AnthropicAdapter` — native Messages API + paginated Models API (`capabilities.<feature>.supported`).
- `OpenCodeZenAdapter` — multi-protocol (Responses / Messages / Chat Completions) with verified hard-coded metadata; `google` and `systemone` protocols are listed but not generically testable.

The adapter factory maps each provider ID to its adapter. The shared `PROVIDER_REGISTRY` is the single static provider catalog; the client fetches it via `GET /api/providers`.

---

## Security Model

| Concern | Implementation |
|---------|---------------|
| **Encryption at rest** | API keys encrypted with AES-256-GCM before SQLite storage |
| **Key file** | Encryption key stored at data/.encryption-key (file permissions 0o600) |
| **No keys in frontend** | Frontend only receives masked keys (sk-a...xyz1) |
| **No keys in logs** | Server never logs decrypted key values |
| **Error sanitization** | Provider error paths redact secrets and bound raw bodies (`@ntk/shared`) |
| **Backend-proxied requests** | All provider API calls originate from the Node.js backend; the browser never handles raw keys |
| **Local-only network** | The application runs entirely locally; no telemetry |

---

## Verification

`npm run verify` runs, in order: typecheck (4 workspaces), production builds, shared tests, server unit/contract tests, REAL SQLite integration tests, production migration tests, and the Playwright responsive suite. Test categories are non-overlapping; each physical test runs in exactly one category.
