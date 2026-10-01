# NTK API Tester v1.0 security

This is an unauthenticated personal loopback application. The supported launcher binds backend and frontend to 127.0.0.1. Strict browser CORS and fixed-provider endpoint protection remain enforced; CORS is not authentication against other local processes. Custom endpoints require your explicit trust.

Credentials are encrypted with AES-256-GCM in packages/server/data/ntk-api-tester.db; the master key is packages/server/data/.encryption-key. Protect the whole folder: anyone possessing both can decrypt credentials. Raw keys are entered once, sent to the local backend, and used in backend memory for requested provider operations. They necessarily travel to the selected provider. Saved plaintext is never returned to the UI.

The source-only FINAL ZIP excludes runtime databases, ciphertext credentials, master keys, env files, browser profiles and secret logs. Header names and authentication implementation remain in source; captured real authorization values do not. Clearly synthetic test fixtures are retained. Verification uses an empty in-memory database and separate synthetic master-key paths, never the owner's retained key file.

Runtime dependency audit must be zero at release. Development-inclusive findings are reported separately; this does not claim every security issue has been excluded. Read [the detailed existing threat model](docs/SECURITY.md), [backup guidance](docs/BACKUP_RESTORE.md) and [deferred deployment cleanup](DEPLOYMENT_CREDENTIAL_CLEANUP.md). No development credential was revoked or deleted in this pass.
