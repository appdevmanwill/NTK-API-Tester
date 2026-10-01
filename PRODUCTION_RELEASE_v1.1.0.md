# PRODUCTION RELEASE RECORD — NTK API Tester v1.1.0

## Product

| Field | Value |
|---|---|
| Product | NTK API Tester |
| Release | **v1.1.0** |
| Edition | Firebase Spark Edition |
| Release date | 2026-10-01 |
| Historical local release | NTK API Tester v1.0 FINAL (immutable archived ZIP — untouched) |

## Source of truth

| Field | Value |
|---|---|
| GitHub | appdevmanwill/NTK-API-Tester (PRIVATE) |
| Main release commit | `0b6df02c29048702b0a5dd2551668fed7c913874` ("Release NTK API Tester v1.1.0" — merge of `firebase-spark-access-control` at `99634cb`) |
| Tag | `v1.1.0` (annotated; points at the final release-documentation commit on main that includes this record) |
| GitHub Release | https://github.com/appdevmanwill/NTK-API-Tester/releases/tag/v1.1.0 |
| Release branch | `firebase-spark-access-control` retained temporarily as historical reference |
| Working tree at release | clean |

## Firebase production

| Field | Value |
|---|---|
| Project | `ntk-api-tester` |
| URL | https://ntk-api-tester.web.app |
| Plan | **Spark** (console-verified 2026-10-01) |
| Billing linked | **NO** |
| Services | Firebase Hosting · Authentication (Google provider only) · Firestore |
| Paid services | NONE — no Blaze, no Cloud Functions, no Cloud Run, no App Hosting, no Secret Manager, no Identity Platform upgrade |
| Deployed build | Roles build (stamped 10/1/2026, 8:40:24 PM), online-accepted; merge into main was documentation-only at the content level (tree identical to the accepted `firebase-spark-access-control` tip) — **redeploy not required** |

## Local components retained

Express backend (loopback-only, strict origin allowlist, Firebase ID-token
verification + approved-admin authorization), SQLite storage, encrypted
API-key vault, provider integrations. Provider API keys never leave the
owner's machine.

## Verification at release

- **Automated checks: 761 unique, all passing** — typecheck 0 errors;
  shared 24; server unit 267; client 28; integration 64; migration 25;
  access/rules emulator 34; responsive 311; onboarding 8. Full suite run on
  the release branch; typecheck + build + access/rules + client suites
  re-run directly on main after the merge (tree verified byte-identical).
- **Secret audit:** all tracked files and the built bundle scanned — clean
  (only the public Firebase web configuration present).
- **Online acceptance (BrowserOS Neo, real Google sessions):** Google
  sign-in, Initial Super Admin + role resolution of production data, live
  Admin → Super Admin promotion with count propagation, custom avatar
  persistence across sessions, truthful backend status wording, sidebar
  cleanup — see FIREBASE_SPARK_ACCESS_CONTROL.md "completion pass".

## No-secrets statement

No provider API keys, OAuth tokens, Firebase ID tokens, GitHub tokens, CLI
credentials, service-account keys, passwords, `.encryption-key`, runtime
databases, or `.env` secrets are committed or bundled. This document
contains none.
