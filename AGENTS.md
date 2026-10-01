# AGENTS.md — NTK-API-Tester Project Rules

## FIREBASE BILLING POLICY — ABSOLUTE REQUIREMENT

This project MUST remain on Firebase Spark permanently.

NEVER:

- link a Cloud Billing account;
- upgrade to Blaze;
- deploy Cloud Functions;
- deploy Cloud Run;
- use Firebase App Hosting;
- enable Secret Manager or another billing-required Google Cloud service;
- execute any CLI/console operation that changes the Firebase pricing plan.

Before every deployment:

1. verify the selected project is Spark;
2. verify no billing account is linked;
3. use only Spark-compatible services;
4. if any required action would need Blaze, DO NOT perform it;
5. redesign within Spark-compatible capabilities where technically sound;
6. if a feature genuinely cannot work safely on Spark, report it instead of upgrading.

The correct outcome when a Spark quota is exhausted is service limitation/shutdown,
NOT automatic paid usage.
