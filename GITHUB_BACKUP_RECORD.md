# GITHUB BACKUP RECORD — NTK API Tester v1.0

## Backup details

| Field | Value |
|---|---|
| GitHub account | appdevmanwill |
| Repository name | NTK-API-Tester |
| Repository URL | https://github.com/appdevmanwill/NTK-API-Tester |
| Visibility | PRIVATE (verified via `gh repo view`) |
| Branch | main (rollback line) · `firebase-spark-access-control` (deployed line) |
| Initial commit | NTK API Tester v1.0 working source backup |
| Backup date | 2026-10-01 (updated same day: access control + roles pass) |

## Scope

This repository backs up the **clean working source** of NTK API Tester v1.0 —
source code, tests, scripts, documentation and safe (masked) evidence screenshots.
The immutable archival FINAL ZIP release is backed up separately and is **not**
part of this repository.

## Excluded categories (enforced via .gitignore)

- Environment files: `.env`, `.env.*` (`.env.example` allowed)
- Encryption material: `.encryption-key`, `*.key`, `*.pem`, credential JSON
- Runtime data: `data/`, `runtime/`, `tmp/`, `temp/`, `*.db`, `*.sqlite*`
- Logs and backups: `*.log`, `*.bak`, `*.backup`
- Archives: `*.zip`, `*.7z`, `*.tar*` (including the FINAL ZIP master)
- Dependencies and builds: `node_modules/`, `dist/`, `build/`, `coverage/`
- Test/tooling artifacts: `.agent-work/`, `test-results/`, `playwright-report/`
- OS/editor junk: `.DS_Store`, `Thumbs.db`, `.idea/`, `.vscode/`

Secret scan before push found no real credentials in tracked files; only
placeholder/test-masked values in unit tests and masked (••••) UI screenshots.

## Firebase policy reminder

This project is **permanently Firebase Spark only** — see `AGENTS.md`.
Never link Cloud Billing, upgrade to Blaze, deploy Cloud Functions / Cloud Run /
App Hosting, or enable Secret Manager. The correct outcome when a Spark quota is
exhausted is service limitation, never automatic paid usage.
