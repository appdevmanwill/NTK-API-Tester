# NTK API Tester v1.0

## Download and use — no development setup

**The ready-made standalone apps do not require Node.js, Python, Rust, Android Studio, Firebase or an NTK account.** Choose your platform below. Windows portable v0.4.2 is the newest approved review build; Windows installer, Linux and Android remain on v0.3.0.

| Platform | Portable / no installation | Installer |
| --- | --- | --- |
| Windows x64 | [Download portable ZIP (v0.4.2)](https://github.com/appdevmanwill/NTK-API-Tester/releases/download/native-v0.4.2/NTK-API-Tester-Windows-x64-Portable.zip) - extract the whole ZIP and open the app | [Download Windows Setup EXE (v0.3.0)](https://github.com/appdevmanwill/NTK-API-Tester/releases/download/native-v0.3.0/NTK-API-Tester-Windows-x64-Setup.exe) |
| Linux x86-64 | [Download portable TAR.GZ (v0.3.0)](https://github.com/appdevmanwill/NTK-API-Tester/releases/download/native-v0.3.0/NTK-API-Tester-Linux-x86_64-Portable.tar.gz) | [Download Linux DEB (v0.3.0)](https://github.com/appdevmanwill/NTK-API-Tester/releases/download/native-v0.3.0/ntk-api-tester_0.3.0.preview1_amd64.deb) |
| Android 8.0+ | — | [Download signed APK (v0.3.0)](https://github.com/appdevmanwill/NTK-API-Tester/releases/download/native-v0.3.0/NTK-API-Tester-Android-v0.3.0.apk) |

- Windows: 64-bit only; both downloads are unsigned. v0.4.2 portable includes an offline guide, redesigned key monitor, per-key percentage and reset information when reported; the previous installer is v0.3.0. Keep the extracted portable folder together and do not bypass OS security warnings.
- Linux: tested on Ubuntu 26.04 x86-64; requires glibc 2.43 or later, a graphical desktop, Zenity and an unlocked Secret Service keyring. Not a universal Linux binary; Ubuntu 24.04 is not supported by this build.
- Android: Android 8.0 or later; signed installable APK, emulator tested; physical-phone acceptance pending.
- Live read-only connection checks support Groq, Google Gemini, OpenRouter, Airforce, Cohere, NaraRouter and SambaNova and require internet. OpenRouter verifies key metadata; Airforce model listings may be publicly accessible and do not by themselves prove authentication. Workspace and backup/restore are on-device. No automatic cloud sync, generation or full older web feature parity.

[Public download page and sample-only web demo](https://appdevmanwill.github.io/NTK-API-Tester/#downloads) · [Windows v0.4.2 release notes](https://github.com/appdevmanwill/NTK-API-Tester/releases/tag/native-v0.4.2) · [Windows v0.4.2 SHA-256](https://github.com/appdevmanwill/NTK-API-Tester/releases/download/native-v0.4.2/SHA256SUMS.txt) | [v0.3.0 releases and checksums](https://github.com/appdevmanwill/NTK-API-Tester/releases/tag/native-v0.3.0) · [Build from source](native/README.md)

## Key health and usage monitoring

In Windows v0.4.2, open **My keys**, add your own key, then choose **Refresh key** or **Refresh all keys**. Older v0.3.0 builds use **API Keys** and **Check health & quota**. Percentage and countdown appear only when the provider reports the relevant data. No reported quota is not zero. The Help page offers a tour, written guide, practice and an offline tutorial. View observed usage, remaining allowance, reset times, last check timestamps and comparison of available metrics. No inference is performed by monitoring; the app will not consume generation tokens. OpenRouter exposes key spend and free-model counters; Groq and SambaNova can report request/token limits when headers are present. For providers that do not return quota information to an ordinary API key, the app explicitly reports unavailable and links to the official account dashboard. Shared account/project budgets are not individual-key consumption. History records observed snapshots, not a complete log of external app requests. The new version can restore older backups; keep a backup before upgrade and do not downgrade a new-format backup. See [the provider capability and monitoring guide](native/docs/USAGE-MONITOR.md).
**Do not enter real API keys in the public sample web demo.** The older web/server source edition and its Windows quick-start below are separate; only that edition requires Node.js.


## Standalone native apps

The native preview runs without the website, Firebase, or an NTK account. Use the [download page](https://appdevmanwill.github.io/NTK-API-Tester/#downloads) for Android, Linux, and Windows or follow [the native build instructions](native/README.md) to build it yourself. The hosted web demo remains sample-only: do not enter real keys there. The older web/server edition is separate.



## Older web/server source edition (separate)

Test, compare and manage AI API credentials locally. This older web/server edition has a 28-provider registry includes implemented adapters, compatible integrations and clearly labeled setup/catalog entries. Future credentials can be added without changing source code when their provider protocol is already implemented.

## Quick start on Windows

1. Extract the complete FINAL ZIP into a folder you control.
2. Install a supported Node.js release from [nodejs.org](https://nodejs.org). Node 22/24 are suitable; final verification records the exact tested version.
3. Double-click **START-NTK-API-Tester.cmd**. On first use it installs locked dependencies with npm ci; internet is needed.
4. Wait for the browser to open at http://127.0.0.1:5173. Keep the launcher window open. Ctrl+C stops the app.

The launcher waits for backend and frontend health, binds to loopback, refuses occupied ports and works from the extracted folder without machine-specific paths. Existing start-server.cmd, run-server.bat, start-client.cmd and start-vite.js are retained as portable entrypoints. Terminal users can run npm ci then node scripts/launch-local.cjs all.

The package requires Chromium for automated verification: if Playwright reports it missing, run npx playwright install chromium. This is a test-only prerequisite, not needed to use the app in your browser.

## Add or obtain a key

Open **API Keys → Add API Key**, choose a provider, then use **Get API Key** or **Setup required** to reach the official provider destination. Official Docs and known pricing links explain account requirements. Free badges are qualified provider information; they do not prove your account entitlement or make every model free. Paste your credential privately in the key field. **Save Only** makes no provider test; **Save & Test** performs lightweight authentication/discovery.

The key is encrypted locally. It is sent to the selected provider only when a provider operation is requested. Custom endpoints must be explicitly trusted. Cloud/catalog-only entries do not gain an implementation merely by adding a credential.

## Validate configured providers

Open **Providers → Validate All Configured Providers**. Missing credentials are **NOT CONFIGURED**, not application failures. Every configured provider is processed independently. Default checks are lightweight. Optional documented zero-cost testing is guarded; previous successes are retained, and OpenRouter generation remains deferred. This FINAL release pass performed no live generation.

With the local backend running: npm run validate:providers. Optional -- --free enables eligible zero-cost tests; it is not required for normal lightweight validation. Existing individual generation/comparison controls can incur provider charges when you deliberately use paid models.

## Provider status

Accepted live evidence is dated September 30, 2026: Groq generation PASS; OpenRouter authentication/discovery PASS with controlled generation deferred by 429; Gemini native authentication/discovery PASS with generation not performed under the zero-paid-inference policy; Zen catalog/auth probe PASS but generation HTTP 403. The other 24 providers are NOT CONFIGURED. No claim that all 28 are live tested.

See [FINAL_RELEASE_NOTES_v1.0.md](FINAL_RELEASE_NOTES_v1.0.md) and [the complete V16 provider matrix](MULTI_PROVIDER_VALIDATION_V16.md).

## Data, backup and security

The supported launch methods consistently use **packages/server/data/**. Both the database and its .encryption-key file are required for restoration. An older root data/ directory, if present, is a separate legacy store; the launcher does not merge, delete or switch to it. Keep it privately until you decide what to do with it.

- [Backup and restore](docs/BACKUP_RESTORE.md)
- [Security and local trust boundary](SECURITY.md)
- [Deferred deployment credential cleanup](DEPLOYMENT_CREDENTIAL_CLEANUP.md)

The FINAL ZIP contains source and sanitized evidence, not retained runtime credentials.

## Troubleshooting

| Issue | Action |
|---|---|
| Node not found | Install Node.js, reopen the launcher. |
| Dependency installation fails | Check internet and Node compatibility; retry npm ci. Preserve package-lock.json. Do not use audit fix --force as troubleshooting. |
| Port 3001/5173 occupied | Close the other app you started, then retry. The launcher refuses to kill or reuse its owner. |
| Database locked | Stop your other NTK instances before retrying. |
| Restored keys missing | Verify you restored the complete packages/server/data folder, including its original master key. |
| Provider 401/403/429 | Consult provider/account status; successful discovery does not prove generation permission. |
| Verification ports 43001/45173 occupied | Stop the test process you own and rerun. Verification never reuses a stale listener. |

## Verification and review

From the project folder: **npm ci**, **npm run verify**, **npm audit --omit=dev**. The browser harness automatically starts isolated servers, waits for real readiness, uses an empty in-memory database and synthetic encryption storage, and shuts down its processes. No manual prestart is supported. Separated shared/unit/integration/migration/responsive/onboarding suites retain unique counts.

See [VERIFY_RESULTS.txt](VERIFY_RESULTS.txt), [REVIEW_HANDOFF.md](REVIEW_HANDOFF.md) and the external ZIP_VERIFICATION_FINAL.txt supplied beside the immutable FINAL archive. This is a local application release, not a public deployment.
