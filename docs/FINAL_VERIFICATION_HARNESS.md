# FINAL cold verification harness

Confirmed V16 defects: a single concurrently/npm/watch chain had only a frontend readiness gate and a 30-second deadline; reuseExistingServer allowed a normal/stale listener, and Vite could change ports. The retained failed log establishes timeout before responsive tests, not a specific provider/database error. Cold scheduling/I/O was a contributing hypothesis, not proven root cause.

FINAL uses Playwright-owned API/UI server entries, direct installed Node entrypoints and dedicated loopback ports 43001/45173. Occupied ports are refused, including non-HTTP listeners. Frontend startup waits for the real backend health JSON; Vite verification mode proxies to the isolated backend and strictPort prevents fallback. Existing normal ports are never used by tests.

Readiness polling ends immediately on success. Per-server 90-second deadlines accommodate measured Windows cold startup and health probing; there is no fixed startup sleep or manual prestart. stdout identifies the separate startup phases. This follows [Playwright's documented multiple webServer/readiness support](https://playwright.dev/docs/test-webserver).

The backend uses an empty in-memory production SQLite connection and a synthetic test-key path. Server-suite setup also forces in-memory SQLite and owns temporary encryption storage. Normal ciphertext format, production migrations and endpoint policy are unchanged. Playwright owns process trees; teardown deletes only marked synthetic verification storage.

Targeted proof covers both occupied-port refusals, proxy health, empty key inventory, all-28 missing-key validation, allowed/denied CORS, configured-provider UI and canonical onboarding links. Final source and exact fresh ZIP must both run npm ci + npm run verify + runtime audit without any prestarted server. The final receipt records actual counts, startup logs, listener cleanup, scans, archive entries and immutable hash.
