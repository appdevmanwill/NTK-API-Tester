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

- Google Sign-In only; first-user bootstrap **Super Admin**; admin approval
  workflow; Super Admin role management (promote/demote with the initial
  Super Admin permanently protected).
- Firestore rules: strict allowlists, atomic bootstrap, role-transition
  pinning, owner-only profile documents, no wildcard grants (see
  `firestore.rules`).
- Local Express backend (owner's machine, loopback only) enforces:
  CORS origin allowlist (hosting origins + dev origins), Private Network
  Access preflight consent for allowlisted origins only, Firebase ID-token
  verification (RS256 vs Google JWKs), and approved-admin authorization via
  a rules-evaluated Firestore REST read of `admins/{uid}`.
- 401 without/invalid token; 403 for valid-but-unapproved identities; 503
  fail-closed on verification infrastructure failure. Both admin roles
  (`admin`, `super_admin`) are authorized for normal API use.

## Online acceptance summary

Verified live (2026-10-01, first pass): Google sign-in, atomic first-admin
bootstrap, Admin Access page, protected routes, session persistence, backend
401/403/200 matrix via direct probes, PNA preflight correctness.

Verified live (2026-10-01, second pass): real second Google account
(feaiccws@gmail.com) — sign-in → PENDING → visible to the admin session →
approved online → full admin access. Loopback fetches from the hosted page
worked in the BrowserOS Neo second window session (no LNA block there).

Verified live (2026-10-01, completion pass): Super Admin model on production
data (legacy records resolved by bootstrap uid), notification bell with live
pending badge, Dashboard access counts, profile dropdown + custom avatar,
promote Admin → Super Admin online, sidebar promo removal — see the final
report of the completion pass.

Two defects were found online (first pass) and fixed through the standard
loop (fix locally → test → redeploy → retest): the missing `/api` prefix in
the hosted API base (now regression-tested) and stale service-worker bundles
after deploy (now a network-first navigation + explicit update prompt — see
FIREBASE_SPARK_ACCESS_CONTROL.md "PWA update strategy").

## Known limitation

Chrome's Local Network Access enforcement may gate the hosted HTTPS page's
requests to the local loopback backend on browsers/profiles that have not
granted the site local-network permission (a one-time browser prompt that
automation cannot click). Server-side behavior is fully verified, and the
BrowserOS Neo sessions used for acceptance reach the backend without issue.
Where the prompt applies, the signed-in owner clicks Allow once; until then
the sign-in card honestly reports the backend state ("ready — connects after
you sign in" when reachable-but-unauthenticated, "offline" only for real
network failure) and all data features remain available through the local
launcher. No security weakening is applied to bypass this.

## Rollback

- Hosting: `firebase hosting:releases:list` / rollback from the console or
  CLI (`firebase hosting:rollback`).
- Rules: redeploy any prior `firestore.rules` via
  `firebase deploy --only firestore:rules`.
- Source: GitHub `appdevmanwill/NTK-API-Tester`, branch
  `firebase-spark-access-control` (main remains the pre-auth rollback point).
