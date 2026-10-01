# Security

NTK API Tester is a personal, local application for testing AI provider API keys. This document describes exactly what happens to your keys — including the places they intentionally travel — and the protections around them.

---

## What Actually Happens to Your API Keys

To authenticate against a provider, the application **must** send your key to that provider's API endpoint. That is how API authentication works; any tool claiming otherwise would be unable to test anything. The truthful data flow is:

1. **Initial entry**: you paste a raw key into the browser UI once. It is sent over the local connection to the backend and is **never returned to the browser after that** — all later responses contain only a masked form (first 3 / last 4 characters).
2. **Encryption at rest**: the backend immediately encrypts the key with **AES-256-GCM** and stores only the ciphertext in the local database. The plaintext is never written to disk.
3. **Decryption on use**: when a test, comparison, or generation request runs, the backend decrypts the key **in memory only**, for that operation.
4. **Credential delivery**: the backend sends the credential to the **configured, verified provider endpoint** — e.g. `https://api.openai.com/v1` for OpenAI, `https://api.anthropic.com` for Anthropic — as the authentication header of the API request you asked for. This is the only category of external destination.
5. **No unrelated third parties**: credentials are not sent to analytics, telemetry, or any endpoint other than the provider being tested. The application has no telemetry.

**Custom OpenAI-compatible endpoints are the exception you must trust explicitly.** A `custom-openai` key is sent to whatever endpoint you configure for it — that is the feature. The UI states this at entry time: *"The API key will be sent to this endpoint for authentication and requests."* Only configure endpoints you control or trust.

---

## Credential Endpoint Control (V11)

The backend enforces where a decrypted key may be sent:

| Provider type | Behavior |
|---|---|
| **Fixed-endpoint providers** (OpenAI, Google Gemini, Anthropic, OpenRouter, Groq, OpenCode Zen) | Always use their canonical registered endpoint. A `baseUrl` stored on or submitted with the key is **rejected at the API and ignored at the adapter layer** — it cannot redirect the credential to another host. |
| **custom-openai** | Accepts a required, strictly validated base URL (see rules below) because the endpoint is yours by definition. |
| **azure-openai** | Accepts a validated per-deployment URL (`https://<resource>.openai.azure.com/...`). |
| **Everything else** (catalog-only, unimplemented) | Uses the registered endpoint; user base URLs are not honored. |

Base URL validation rules for user-configured endpoints:

- Remote hosts **must** use `https://`.
- `http://` is permitted **only** for explicit loopback development endpoints (`localhost`, `127.0.0.1`, `[::1]`).
- Dangerous schemes (`javascript:`, `file:`, `data:`, `ftp:`, `ws:`, …) and malformed URLs are rejected outright.
- A developer escape hatch (`NTK_ALLOW_BASEURL_OVERRIDE=1`) can re-enable overrides for fixed providers for local protocol testing. It is **off by default** and logs a warning that the credential will be sent to the overridden endpoint.

Protocol truthfulness: providers without a real adapter implementation (catalog-only, or requiring unimplemented configuration) are **never** executed through a generic OpenAI-compatible adapter — their credentials are not sent anywhere, and the API returns a clear "Provider protocol is not implemented" error instead.

---

## API Key Encryption

All API keys are encrypted using **AES-256-GCM** before being stored in the database.

| Detail | Value |
|--------|-------|
| Algorithm | AES-256-GCM |
| Key Size | 256 bits (32 bytes) |
| IV Size | 128 bits (16 bytes) |
| Authentication | GCM auth tag (tamper detection) |
| Storage Format | iv:authTag:encryptedData (all hex-encoded) |

Each encryption operation generates a new random IV, so identical keys produce different ciphertext.

---

## Key Storage and the Honest Threat Model

Encrypted keys live in `packages/server/data/ntk-api-tester.db`; the AES master key lives in `packages/server/data/.encryption-key` — **in the same directory**.

What that genuinely means:

- Copying **only the database file** is insufficient to decrypt credentials — the master key is required.
- Copying or compromising **both** the database **and** `.encryption-key` (i.e. the whole `data/` directory) **does allow decryption**. This design favors local portability (one folder to back up or move) over resistance to a full-directory compromise.
- **Protecting the complete `data/` directory is the real security boundary.** Do not share, sync to untrusted clouds, or expose it.
- An optional stronger mode using OS-protected secret storage (Windows DPAPI / macOS Keychain) may be added later; it is not implemented today.

Do not overestimate file-permission guarantees: on Unix-family systems the key file is created with `chmod 600`; on Windows the file receives standard owner-oriented ACLs by default. These raise the bar but are not a substitute for protecting the whole directory and your user account.

---

## Key Masking

API keys are never displayed in full after initial entry. The masking function shows only the first 3 and last 4 characters:

| Original | Masked |
|----------|--------|
| sk-abc123def456ghi789xyz1 | sk-a••••xyz1 |
| gsk_abc123def456ghi789xyz1 | gsk••••xyz1 |

Keys with 8 characters or fewer are fully masked. Raw keys are never returned by any API endpoint after the initial submission.

---

## Network Security

All communication with AI providers happens through the local Node.js backend:

```
Browser -> Local Backend (127.0.0.1:3001) -> Configured provider endpoint
```

- The browser never makes direct requests to provider APIs.
- API keys are decrypted only in the backend process memory, only when needed.
- The decrypted credential **is** sent to the configured/verified provider endpoint when authenticating or making a request — necessarily, as described above — and to no other external destination.

### Server binding

The backend binds to **127.0.0.1 (loopback) only** by default. It is not reachable from the network unless you explicitly opt in:

- Default: `127.0.0.1` — only local processes can connect.
- Opt-in: set `NTK_BIND_HOST` (e.g. for intentional LAN use). Startup then prints an explicit security warning; broad exposure is your deliberate, configured choice.
- The startup log always states the actual bound host.

### Browser origins (CORS)

The API answers CORS preflight/permission only for the expected local UI origins:

- `http://localhost:5173` and `http://127.0.0.1:5173` (Vite dev server)
- `http://localhost:4173` and `http://127.0.0.1:4173` (production preview)
- Extra origins can be added via `NTK_ALLOWED_ORIGINS` (comma-separated; `*` is refused).

Unapproved browser origins receive **no CORS permission** (403, no `Access-Control-Allow-Origin` header).

**CORS is not authentication.** It restricts which browser origins a page may use to read responses; it does not stop non-browser clients. Loopback-only binding is the actual network boundary — that is why both exist.

---

## Provider Error Sanitization

Provider error paths never expose or persist raw response bodies, API keys, or Authorization headers:

- `sanitizeProviderErrorDetail` / `providerHttpErrorMessage` (in `@ntk/shared`) reduce provider bodies to a short, redacted, length-bounded detail
- Secret-looking values (sk-/gsk-/Bearer tokens/JWTs/long hex or base64 blobs) are replaced with `[REDACTED]`
- Persisted error messages (test history, usage records) go through the same sanitization, including the tests and compare routes
- Covered by `error-sanitization.test.ts` and the V11 security suites, including secret-redaction assertions

---

## Logging Safety

API keys are protected in logs and error output:

- Decrypted key values are **never** written to log files
- Error messages from provider API calls contain only HTTP status codes and sanitized error text
- The console.error global handler sanitizes output
- Client-side code never receives or displays raw keys

---

## Backup Security

When backing up or moving your data, remember that the database and master key together decrypt your credentials:

| Do | Don't |
|----|-------|
| Copy the entire data/ folder together (and protect it) | Share the data/ folder with others |
| Store backups in a secure, preferably encrypted location | Upload backups to public cloud storage unencrypted |
| Keep the encryption key file with the database when migrating | Treat a database-only copy as "safe to share" — it is safer, but treat both as sensitive |

---

## Threat Model (accurate)

| Threat | Reality / Protection |
|--------|-----------|
| Someone copies only your database file | They cannot decrypt keys without `packages/server/data/.encryption-key` |
| Someone copies your **entire data/ directory** | **They can decrypt your credentials** — the master key is there. Protect the whole directory. |
| Someone reads your server logs | No decrypted keys appear in logs |
| Someone accesses the browser UI | Only masked keys are shown; raw keys are never in the frontend after submission |
| A web page on another origin tries to call the local API | Rejected: strict CORS allowlist, no permission granted |
| A non-browser process on another machine calls the local API | Cannot connect: server binds to 127.0.0.1 by default |
| A non-browser process **on this machine** calls the local API | The API is unauthenticated local-loopback by design; any local process you run is within your trust boundary. Don't run untrusted software. |
| Network sniffing between you and a provider | Between backend and provider: the provider endpoint is HTTPS. Credentials do travel there by design. |
| A stored/edited `baseUrl` redirects a key to an attacker's host | Impossible for fixed-endpoint providers: overrides are rejected/ignored; custom endpoints must pass strict https/loopback validation |
| A provider echoes secrets back in an error body | Error sanitization redacts secret-looking values before any exposure or persistence |
| A catalog-only provider's key gets sent somewhere | It never is: no adapter is created for it |

---

## Recommendations

1. **Protect the entire `data/` directory** — it is the real security boundary (database + master key together decrypt everything)
2. **Do not commit** the data/ folder to version control
3. **Do not share** your data/ folder or encryption key file
4. **Use strong, unique API keys** from your providers
5. **Rotate keys** if you suspect they have been compromised elsewhere
6. **Only add custom-openai endpoints you trust** — your key is deliberately sent there
7. Keep `NTK_ALLOW_BASEURL_OVERRIDE` unset unless you are doing local protocol development and understand the warning
