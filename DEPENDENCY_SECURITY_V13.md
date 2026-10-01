# NTK API Tester — Dependency Security Validation v13

Date: 2026-09-30 (Africa/Lagos). Scope: local dependency security and reproducibility. Package versions remain 1.0.0.

## Outcome and scope

VERIFIED: the installed runtime ORM changed from **drizzle-orm 0.38.4 to 0.45.2**, pinned exactly in both packages/db and packages/server. GHSA-gpj5-g38j-94v9 / CVE-2026-39356 no longer appears in npm audit. Runtime-only audit reports **zero advisories**. The full development-inclusive audit reports **six moderate package findings, zero high and zero critical**, arising from two underlying advisory IDs.

Application vulnerable path found: **NO**, within the inspected production source. This is a source assessment of this advisory, not a claim that every possible security issue has been excluded.

No provider calls, added provider, UI redesign, schema changes, database reset, cloud mutation or deployment were performed. V12 application behavior and tests are preserved.

## Official advisory and version choice

The [GitHub reviewed advisory](https://github.com/advisories/GHSA-gpj5-g38j-94v9) lists stable versions below 0.45.2 as affected. Exploitation requires attacker-controlled identifiers or aliases. Static schema definitions and allowlisted identifiers do not meet that condition. The [official 0.45.2 release](https://github.com/drizzle-team/drizzle-orm/releases/tag/0.45.2) records the identifier/alias escaping fix.

**Package affected before upgrade: YES. Package affected after upgrade: NO. Application exploitable path demonstrated: NO.**

0.45.2 is the first patched stable release and the smallest stable security target specified for this pass. No beta or RC is used. Its npm peer metadata supports better-sqlite3 >=7; the existing **better-sqlite3 12.11.1** remains locked and unchanged. Both ORM manifests use the exact version, preventing the dependency range from resolving back to the affected line.

Command: npm install drizzle-orm@0.45.2 --save-exact -w packages/db -w packages/server. Lockfile updated by npm; no force audit fix or manual lock rewrite. Comparing package versions in the before/after lockfiles finds only drizzle-orm changed; npm also refreshed peer/optional metadata on unchanged versions.

## Source search and exploitability evidence

Production search covered packages/**/*.ts and *.tsx, excluding __tests__ and dist:

```text
rg -n 'sql\.identifier|sql\.raw|\.as\(|alias\(|sqliteTable\(|\.prepare\(|\.exec\(' packages -g '*.ts' -g '*.tsx' -g '!**/__tests__/**' -g '!**/dist/**'
```

- No production sql.identifier(), sql.raw(), .as() or alias() calls were found.
- packages/db/src/schema.ts:5,15,42,74,103,124,133,154 declares eight tables with literal names. Column and unique-index names are static literals.
- packages/db/src/migrate.ts:4 and :11 constructs PRAGMA/ALTER identifiers in private helpers. Every helper call at :173–204 supplies internal literal table, column and definition strings. The exported migrateDatabase() accepts only a database object; no request input reaches these identifier strings.
- The other migration SQL blocks are static. The row-number alias rn and unique_api_key_model index are fixed text.
- packages/server/src/routes/usage.ts:18,21,70,73 and routes/tests.ts:32,35 interpolate date values as SQL parameters against static schema columns.
- routes/tests.ts:42 and routes/history.ts:14 order by static timestamp columns. Models/key IDs enter eq() filters or persisted values, not identifier names.
- Additional review searched SQL imports, bracketed request-derived selections, dynamic aliases and orderBy() calls. No dynamic request-controlled identifier construction surfaced.

The migration helper is raw SQLite SQL, independent of Drizzle's escaping API. It is safe for its current internal-constant call sites; future user-controlled callers would require separate validation. No unnecessary migration rewrite was made.

An isolated synthetic probe compiled a SQLite identifier containing a double quote with the installed ORM and confirmed the delimiter is doubled: PASS. It used no database or credentials.

## Drizzle Kit compatibility and deliberate deferral

**drizzle-kit 0.30.6 → 0.30.6 (unchanged)**. Its manifest remains ^0.30.0. Fresh schema generation before and after the ORM change succeeded, each discovering the same eight tables. Generated SQL is byte-identical.

Compatibility check used only source:
```text
npx drizzle-kit generate --schema=packages/db/src/schema.ts --dialect=sqlite --out=.agent-work/v13/kit-baseline
npx drizzle-kit generate --schema=packages/db/src/schema.ts --dialect=sqlite --out=.agent-work/v13/kit-upgraded
```

The CLI output is inspection evidence, not the application's production migration. Production still uses packages/db/src/migrate.ts. No db:push, db:migrate, Studio or connection to user databases was run.

npm proposes kit 0.31.11 across the current manifest's minor-version boundary. The [official kit release](https://github.com/drizzle-team/drizzle-orm/releases/tag/drizzle-kit@0.31.11) and npm metadata were checked: that version uses esbuild ^0.25.4 but still depends on @esbuild-kit/esm-loader ^2.5.5. Consequently it improves the direct esbuild branch but does not establish complete removal of the old loader's nested esbuild. A kit change is unnecessary for demonstrated compatibility and is deferred to a separately validated tooling update.

## Every remaining audit finding

Audit JSON is included in docs/DEPENDENCY_AUDIT_V13.json; runtime-only JSON in docs/DEPENDENCY_AUDIT_RUNTIME_V13.json. Development-inclusive npm audit exits 1; npm audit --omit=dev exits 0. Nonzero audit status is recorded separately from build/test success.

| Package / locked version | Severity | Dependency relationship | Runtime/dev | Affected path exercised by NTK? | Safe upgrade available? | Decision and reason |
|---|---|---|---|---|---|---|
| drizzle-kit 0.30.6 | Moderate | Direct, db devDependency | Dev only | Schema generation uses transforms; affected esbuild HTTP serve mode is not used. No Studio was started. | npm proposes 0.31.11; not a complete demonstrated loader-chain fix. | Deferred: compatibility passes, production does not use kit, avoid an unnecessary tooling boundary change. |
| @esbuild-kit/esm-loader 2.6.5 | Moderate | Transitive via kit | Dev only | Loader transformation can run in kit; vulnerable esbuild HTTP serving is not invoked. | Package is deprecated in favor of tsx; kit 0.31.11 still declares this loader. | Deferred with kit; do not override or remove internals without validating tooling. |
| @esbuild-kit/core-utils 3.3.2 | Moderate | Transitive via loader | Dev only | Transform utilities can run; esbuild serve path is not invoked. | No complete in-range remediation established; deprecated package. | Deferred with loader; avoid unsupported forced transitive overrides. |
| esbuild 0.19.12 and nested 0.18.20 | Moderate | Transitive via kit / core-utils | Dev only | Affected esbuild serve() HTTP server is not used by project scripts. Vite and tsx resolve separate patched versions 0.25.12 and 0.28.2. | Patched esbuild >=0.25.0 exists, outside these parents' current ranges. | Deferred: replacing old parents' internals crosses compatibility ranges; no affected serve path in this project. |
| vitest 3.2.7 | Moderate | Direct, shared/server devDependency | Test only | Node-environment vitest run; no Vitest browser mode or public mocker/interceptor plugin configuration. | Stable 4.1.11 patched, but requires a major upgrade; no 3.x fix planned. npm suggests 5.0.2. | Deferred: separate major test-tool migration, preserve accepted V12 test semantics. |
| @vitest/mocker 3.2.7 | Moderate | Transitive via Vitest | Test only | Unit mocking is used; the advisory's redirect-registration dev-server path is not configured. Browser QA uses separate Playwright. | Same Vitest 4.1.11+ major upgrade. | Deferred with Vitest, rather than independently mismatching its internal mocker package. |

Underlying advisories:

- [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99): esbuild's serve feature could expose development responses cross-origin; fixed in 0.25.0. Four package findings propagate this one issue.
- [GHSA-82fw-gwwq-j7x9 / CVE-2026-84373](https://github.com/advisories/GHSA-82fw-gwwq-j7x9): redirect mock registration can read disallowed files through exposed development-server plugins. Fixed in stable 4.1.11; the advisory explicitly says 3.x will not receive a backport. Two package findings share this issue.

Searches for mockerPlugin, interceptorPlugin, @vitest/mocker, browser-mode configuration and esbuild serve() found no project use. All server/shared Vitest configs run the Node environment. Playwright launches the ordinary application independently, without the vulnerable mocker plugins.

Deferral is explicit and limited to the current local workflow. These packages remain affected; zero production audit findings does not mean a zero-advisory full dependency tree. A future tooling/server-exposure change must reassess reachability.

## Regression and preservation

Six baseline commands passed before dependency edits: typecheck:all, build:all, test:shared, test:unit, test:integration and test:migration. Counts: shared 21, unit 209, integration 47, migration 23.

Post-upgrade full verification: **VERIFIED / PASS, exit 0**.

| Gate | Result |
|---|---|
| Typecheck all | PASS |
| Build all | PASS |
| Shared | 21 PASS |
| Unit/security/contracts | 209 PASS |
| Real SQLite integration | 47 PASS |
| Production migration | 23 PASS |
| Responsive/browser | 306 PASS (11.4 minutes) |
| npm run verify | exit 0; unique total 606 |
| Fresh verification-copy npm ci | exit 0 |

Browser checks cover 320–1920px layouts, navigation/reloads, dialogs, long content, resize stress and both V12 API-key action tests. Fresh API Keys empty-state screenshots at 390×844 and 1440×900 were visually inspected: no visible overflow. Included under docs/evidence-v13/. No physical-device or Safari verification is claimed.

Environment: Windows, Node v26.7.0, npm 11.19.0. Existing bundle/dependency deprecation warnings remain; no performance redesign was attempted.

Production and test source hashes were compared before/after the dependency change: 281 files unchanged (including local test assets). No tests disabled, skipped or replaced with database mocks.

Integration still uses Express + Supertest + real Drizzle + better-sqlite3 + production migrateDatabase(), mocking only external provider behavior. Migration tests cover fresh eight-table schema, legacy pricing/access/capability upgrades, record preservation, idempotency, duplicate handling, unique-index enforcement and loud migration failure. V12 Groq metadata, protocol selection, quota persistence/reset parsing, observed usage/access semantics, API-key UI actions, CORS, loopback binding, endpoint control and sanitization remain intact.

Full verification runs in a fresh source copy with its own npm ci and NTK_DB_PATH=:memory:, avoiding user database use. The final ZIP will receive an independent fresh extraction, npm ci, npm run verify and separately recorded audit. See ZIP_VERIFICATION_V13.txt beside the immutable archive for the completed exact-artifact proof and SHA-256.

## Files, data, scope and rollback

Changes: two ORM manifests, npm lockfile, this report, sanitized audit JSON, README and historical live-report clarification, source-only packaging/scanner tooling, VERIFY_RESULTS.txt and REVIEW_HANDOFF.md. No application source/schema/migration or tests changed.

No user API credential was requested or accessed for V13. User databases were not reset or packaged. Normal synthetic test encryption may use a local encryption master during the original baseline; this is not a provider key lookup or live request. Full post-upgrade verification uses fresh copies. No temporary-key revocation is performed; the user controls timing during local development. Credential cleanup is reviewed at deployment readiness.

The accepted V12 ZIP and pre-edit manifests/lockfile/handoff/results remain preserved locally; .agent-work/v13 stores excluded evidence. No .git exists, so no Git changes, push or release are claimed. Rollback restores the previous ORM manifests and lockfile followed by npm ci; it needs no schema rollback.

This pass closes the specified runtime package advisory and assesses reproducibility. It is not a production release or deployment-readiness declaration.
