# FIREBASE SPARK DEPLOYMENT — NTK API Tester

Deployment record for the private Firebase Hosting deployment. Live and
acceptance-tested 2026-10-01. See `FIREBASE_SPARK_ACCESS_CONTROL.md` for the
full authorization design and test accounting.

## Deployment facts

| Field | Value |
|---|---|
| Firebase account | trotipac@gmail.com (project owner) |
| Project ID | `ntk-api-tester` |
| Pricing plan | **Spark** (console-verified; no billing account linked) |
| Hosting URL | https://ntk-api-tester.web.app |
| Alternate URL | https://ntk-api-tester.firebaseapp.com |
| Deployed targets | Firebase Hosting (SPA bundle) + Cloud Firestore rules |
| Source branch | `firebase-spark-access-control` |
| Source revision | matches the commit titled "Deploy-ready: hosted API base fix + online acceptance" on that branch |

## Services

- **Used (all Spark)**: Hosting, Authentication (Google provider only),
  Firestore (authorization metadata only).
- **Deliberately NOT used (billing-required)**: Cloud Functions, Cloud Run,
  App Hosting, Secret Manager, Identity Platform upgrade, any paid API.

## Security configuration (as deployed)

- Google Sign-In only; first-user bootstrap admin; admin approval workflow.
- Firestore rules: strict allowlists, atomic bootstrap, no wildcard grants
  (see `firestore.rules`).
- Local Express backend (owner's machine, loopback only) enforces:
  CORS origin allowlist (hosting origins + dev origins), Private Network
  Access preflight consent for allowlisted origins only, Firebase ID-token
  verification (RS256 vs Google JWKs), and approved-admin authorization via
  a rules-evaluated Firestore REST read of `admins/{uid}`.
- 401 without/invalid token; 403 for valid-but-unapproved identities; 503
  fail-closed on verification infrastructure failure.

## Online acceptance summary

Verified live: Google sign-in, atomic first-admin bootstrap, Admin Access
page, protected routes, session persistence, backend 401/403/200 matrix via
direct probes, PNA preflight correctness.

Two defects were found online and fixed through the standard loop
(fix locally → test → redeploy → retest): the missing `/api` prefix in the
hosted API base (now regression-tested) and stale service-worker bundles
after deploy (standard PWA update behavior — hard refresh delivers updates).

## Known limitation

Chrome's Local Network Access enforcement gates the hosted HTTPS page's
requests to the local loopback backend until the user grants the site
local-network permission (a one-time browser prompt that automation cannot
click). Server-side behavior is fully verified; the one manual confirmation
(owner clicking Allow on their own Chrome) remains open. Until granted, the
hosted app honestly shows "Local backend: offline" and all data features
remain available through the local launcher. No security weakening is
applied to bypass this.

## Rollback

- Hosting: `firebase hosting:releases:list` / rollback from the console or
  CLI (`firebase hosting:rollback`).
- Rules: redeploy any prior `firestore.rules` via
  `firebase deploy --only firestore:rules`.
- Source: GitHub `appdevmanwill/NTK-API-Tester`, branch
  `firebase-spark-access-control` (main remains the pre-auth rollback point).
