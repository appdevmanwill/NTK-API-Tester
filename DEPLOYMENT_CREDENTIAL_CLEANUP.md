# Deployment credential cleanup — deferred owner checklist

This checklist is for **deployment preparation**, after development/testing ends. It is not an instruction to revoke keys now. No account credential was revoked, deleted or reset during final release closure. Never record actual key values here.

- Review temporary provider credentials currently used for Groq, OpenRouter, Google Gemini and OpenCode Zen; revoke demo/testing keys at the provider when the owner decides development is complete.
- Review any additional local or legacy credentials privately; do not infer that unconfigured registry providers have accounts or keys.
- Create fresh operational credentials where desired, with appropriate account access, scope, quotas and spending limits; validate them deliberately.
- Remove obsolete saved local key entries only after a protected backup and owner approval; local deletion and provider revocation are separate actions.
- Protect the full packages/server/data directory and any legacy root data backup. Database plus master key permits decryption.
- Before any intentional credential-storage reset, back up the matching database/master-key pair and confirm restoration. Do not delete or replace the master key casually.
- Exclude runtime databases, master keys, env files, provider request captures, real authorization values, browser profiles/cookies, private backups and raw-key screenshots from source/review/deployment artifacts.
- Review diagnostic logs, shell history and demo artifacts privately for obsolete sensitive information; preserve necessary safe evidence.
- Keep loopback defaults, strict CORS and fixed-endpoint credential controls. Public hosting would require a separately authorized security/deployment design.

Account-side actions are performed by the owner. The source-only v1.0 FINAL archive does not contain the retained development credentials.
