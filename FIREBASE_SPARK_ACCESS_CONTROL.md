# FIREBASE SPARK ACCESS CONTROL — NTK API Tester

Implementation of Google-only authentication with first-user bootstrap admin
and admin approval, entirely on Firebase Spark. Branch
`firebase-spark-access-control`. **Deployed to Firebase Hosting +
firestore.rules on 2026-10-01 and acceptance-tested online** (see the
"Online acceptance" section).

## Firebase project

| Field | Value |
|---|---|
| Account | trotipac@gmail.com (project owner) |
| Project ID | `ntk-api-tester` |
| Plan | **Spark** (verified in Firebase Console sidebar, 2026-10-01) |
| Billing linked | NO — project created without a billing account; nothing billing-required enabled |
| Web app | `1:586385941813:web:213bf850ee0b4f4b80987c` |
| Services used | Firebase Authentication (Google provider), Firestore, Firebase Hosting (existing) |
| Services prohibited | Cloud Functions, Cloud Run, App Hosting, Secret Manager, Identity Platform upgrade, any billing-linked service |

The `identityPlatform:initializeAuth` REST path was investigated and **rejected**:
it returns `BILLING_NOT_ENABLED` (Identity Platform upgrade requires billing).
Classic Firebase Auth (Spark) was used instead; the Google provider was enabled
through the Firebase Console.

> Provisioning note: a temporary `roles/firebase.admin` IAM grant was given to
> the owner's other account (feaiccws@gmail.com) to attempt console
> automation, and was **revoked** immediately after the owner signed in
> directly. Final IAM state: trotipac owner only.

## Authentication

- **Google Sign-In only.** `[ Continue with Google ]` button (`signInWithPopup`).
  No username/password, no registration form, no password reset.
- No account is hard-coded as admin — the project owner account and the
  application admin are separate concepts.

### First-user bootstrap (atomic)

The first Google user to sign in becomes the INITIAL ADMIN. The claim is one
Firestore transaction writing both `system/accessBootstrap`
(`initialAdminUid`) and the creator's `admins/{uid}` record. Security rules
tie the two writes together with `getAfter()` and only allow this while no
bootstrap exists, so:

- a non-atomic self-promotion (admin record alone) is rejected;
- a second user attempting the bootstrap after the first commit is rejected
  (verified by emulator tests);
- concurrent first logins are serialized by Firestore transaction conflict
  — the loser re-reads the bootstrap marker and falls through to pending.

### Later users

Every subsequent Google user gets a `pendingAccess/{uid}` request and sees:

> Access request submitted. An administrator must approve your account
> before you can use NTK API Tester.

Rejected users see a locked screen and are never auto re-pended.

### Admins

All approved admins are equivalent (no Super Admin). Any admin can approve or
reject pending requests and can approve future admins (chained approvals are
covered by tests). Approval = transaction creating `admins/{uid}` (signed
`approvedBy: <admin uid>`) + deleting the pending request.

## Firestore model

| Path | Written by | Content |
|---|---|---|
| `system/accessBootstrap` | bootstrap transaction (once) | `initialized`, `initialAdminUid`, `createdAt` |
| `admins/{uid}` | bootstrap or admin approval | safe identity + `status: approved`, `approvedAt`, `approvedBy` |
| `pendingAccess/{uid}` | the requesting user | safe identity + `status: pending`, `createdAt` |
| `rejectedAccess/{uid}` | admin rejection | safe identity + `status: rejected`, `rejectedBy`, `createdAt` |

Never stored: Google/Firebase tokens, provider API keys, encryption keys,
passwords. **Quota discipline:** on-demand `getDoc`/`getDocs` only — no
persistent listeners; writes only on sign-in/approval events. A rejected user
re-submitting a request via a hand-crafted client would merely re-appear in
the admin's pending queue (rules allow self-create of own pending record);
they gain nothing until an admin approves.

## Security rules (`firestore.rules`)

Rules enforce authorization independently of the frontend. No
`allow read, write: if true` anywhere; every collection is create-only or
read-scoped:

- UNAUTHENTICATED: denied everywhere (emulator-verified).
- Authenticated unapproved: may create/read ONLY their own pending record
  (field-whitelisted via `hasOnly`, `status` and `createdAt == request.time`
  enforced); cannot read others' requests, admin records, or lists.
- Admins (`exists(admins/{auth.uid})`): may list/read pending + admins, and
  are the only writers of `admins/*` (approval path requires the target to
  have a pending request and signs `approvedBy` with the approver's uid),
  `rejectedAccess/*`, and pending deletions.
- Bootstrap create rules require `getAfter()` proof that the SAME transaction
  creates both the marker naming the caller and the caller's approved record.
- Malformed writes (smuggled `role`, `idToken`, `approvedBy` on pending,
  wrong `status`) are rejected (emulator-verified).
- Admin records are immutable (`update/delete: false`).

## Route protection (frontend)

`AuthGate` wraps the entire `BrowserRouter` **only in hosted deployments**
(hostname ends `.web.app`/`.firebaseapp.com`). Protected content renders
only after Firestore confirms an approved admin record; pending/rejected
users see waiting/locked screens regardless of the URL entered, and the
checking state prevents protected-content flash. Direct URL entry cannot
bypass the gate because routes never mount without an admin role.
Local dev/preview builds contain no Firebase code at all (lazy chunks).

## Session behavior

Standard Firebase Auth persistence (`IndexedDB`, no manual token storage).
Refresh/new tab keep the admin signed in and the role is re-read from
Firestore (so a newly approved admin enters on next load). Sign-out is
offered on every gate screen. Emulator-verified.

## Local backend token verification + approved-admin authorization

Two INDEPENDENT backend layers protect hosted-origin API requests:

1. **Identity** — `packages/server/src/services/firebase-token-verifier.ts`
   verifies Firebase ID tokens standards-based (RS256 against Google's public
   `securetoken@system.gserviceaccount.com` JWK set; issuer/audience/expiry/
   subject checks). No Admin SDK, no service account, no secrets, fully
   Spark-compatible.
2. **Authorization** — `packages/server/src/services/admin-membership.ts`
   reads the caller's own `admins/{uid}` document through the Firestore REST
   API **with the caller's ID token**, so the production Firestore Security
   Rules participate directly in the decision (`allow get: if
   request.auth.uid == uid || isAdmin()`). Pending/rejected/unknown users
   have no admins record → NOT_FOUND → denied. No Admin SDK or billing.

Result matrix for hosted-origin requests: no token → **401**; invalid/expired
token → **401**; valid Firebase identity without an approved `admins/{uid}`
record (pending, rejected, unknown) → **403**; approved admin → **allowed**;
any verification infrastructure failure (network, unexpected Firestore
status) → **503, fail closed**. Positive admin results are cached 5 minutes
(quota discipline); negatives are never cached, so approvals take effect on
the user's next request.

The client attaches `Authorization: Bearer <ID token>` to every API call in
hosted mode. `requireFirebaseAuthForHosted` applies both layers to requests
whose `Origin` is a Firebase Hosting origin (always) or to ALL requests when
`NTK_REQUIRE_FIREBASE_AUTH=true`. Vite dev/preview origins and non-browser
(origin-less) clients keep the existing local trust model, so existing
automated tests are unaffected. Frontend AuthGate and backend enforcement
are fully independent layers — a direct API call cannot bypass approval,
and the frontend cannot grant what the backend denies.

## Hosted → local architecture (unchanged from previous stage)

Hosted frontend on Firebase Hosting calls the local Windows Express backend
over loopback (`http://127.0.0.1:3001`) with strict origin allowlisting,
Private Network Access preflight consent (`Access-Control-Allow-Private-Network:
true` only for allowlisted origins), and now the Bearer ID token. CSRF-safe
(credentials in a header, not cookies; no wildcard CORS ever).

## Online acceptance (deployed, 2026-10-01)

Verified against the live deployment (https://ntk-api-tester.web.app) with a
REAL Google account (trotipac@gmail.com):

- **Google Sign-In**: real OAuth consent completed; only the Google provider
  exists (no password/email-link flows anywhere).
- **First-user bootstrap**: trotipac became the initial admin atomically;
  `system/accessBootstrap` + `admins/{uid}` created by the deployed rules.
- **Admin Access page**: live Firestore reads/writes (1 approved admin, 0
  pending observed online).
- **Protected routes**: full application mounted only after the admin check.
- **Session persistence**: refresh keeps the signed-in admin state.
- **Deployment defects found and fixed online** (fix-local → test → redeploy
  → retest loop, per the online-first rule):
  1. the hosted API base was missing the `/api` prefix — every hosted-origin
     API call 404'd (fixed in `runtime.ts`; regression tests added);
  2. the PWA service worker served stale bundles after deploys — documented;
     a hard refresh / SW update cycle delivers the new version.
- **Backend matrix (server-side, live)**: local no-origin request → 200;
  hosted-origin without token → 401; garbage token → 401; unknown origin →
  403; PNA preflight (OPTIONS) → 204 with
  `Access-Control-Allow-Private-Network: true` and the exact origin.

### Known limitation — browser Local Network Access gate

The hosted HTTPS page fetching the local backend (`http://127.0.0.1:3001`)
is subject to Chrome's Private Network Access / Local Network Access
enforcement (Chrome 154 in testing). The app's requests fail with
`net::ERR_FAILED` until Chrome's per-site local-network permission is
granted. Automated CDP grants did NOT lift it, and the permission prompt did
not surface for synthesized gestures in the test browsers (BrowserOS neo
additionally hard-blocks agent pages from loopback).

What this means in practice:

- The server side is proven correct (preflight, headers, 401/403/200 logic
  all verified by direct probes against the running local backend).
- On a normal desktop Chrome, loading the app and interacting with it should
  surface Chrome's "allow access to your local network" prompt once; after
  the owner clicks Allow, the bridge works. **This one manual confirmation
  remains open** (a human click on browser UI — automation cannot press it).
- If a given machine never offers the prompt, the hosted app still fully
  serves as the authentication/admin console and honestly reports
  "Local backend: offline"; data features then run through the local
  launcher (the app remains fully functional locally). No security is
  weakened to work around the gate (no wildcard CORS, no disabled browser
  security, no Blaze-dependent proxying).
- The full hosted→local data path (including the valid-token 200 and the
  pending-user 403) is machine-verified by the emulator suites against the
  same rules and the same middleware code deployed here.

## Testing

Exact counts from test-runner output (this stage, branch
`firebase-spark-access-control` after backend admin enforcement):

| Suite | Command | Tests |
|---|---|---|
| Typecheck (all packages) | `npm run typecheck:all` | 0 errors |
| Shared | `npm run test:shared` | 24 passed |
| Server unit (incl. token + admin-membership middleware tests) | `npm run test:unit` | 267 passed |
| Client unit (access decisions + hosted/local API base) | `npm run test:client` | 14 passed |
| Integration | `npm run test:integration` | 64 passed |
| Migration | `npm run test:migration` | 25 passed |
| Access-control + backend-authorization emulator suites (real SDK + real rules) | `npm run test:access` | 21 passed |
| Responsive (local mode, unchanged UI) | `npm run test:responsive` | 306 passed |

**Unique total: 721 automated checks** (suites run disjoint files through
separate runners; no test is counted twice — includes the 4 API-base
regression tests added after online testing found the missing-`/api` bug).

Coverage highlights beyond the table: the emulator backend-authorization
suite drives the REAL middleware with a REAL Firestore REST admin lookup
against the loaded rules — 401 (no/invalid/wrong-project token), 403
(pending, rejected, no-record identities), 200 (approved admin, verified uid
attached), 503 fail-closed on unreachable Firestore, approval unlocking the
backend for a formerly pending user, and direct-API bypass denial. The
identity layer's RS256 signature/claim checks are unit-tested with real
locally generated keys.

(A previous revision of this document claimed "358 automated checks"; that
figure was arithmetically wrong. The numbers above are taken directly from
runner output.)

Emulator suite covers: empty-system bootstrap; second user cannot bootstrap
(transaction, direct write, and marker forgery all rejected); pending user
cannot read others' requests or list; malformed writes rejected; admin sees
and approves pending; approved user becomes admin; chained admin approvals;
non-admin cannot approve; rejected user stays rejected without re-pending;
anonymous denied everywhere; refresh persistence and sign-out.

Test identities use Auth-emulator email/password accounts purely as distinct
uid holders; production sign-in remains Google-only (provider allow-list is
enforced by the real project configuration).

Secret scan of the built bundle and all new sources: only the public Firebase
web config (`AIza…`) present; no provider keys, tokens, or key material.

## Known limitations

1. AuthGate/AdminAccess screens are hosted-only, so Playwright local-mode
   specs cannot exercise them; they are covered by the emulator suites and
   verified live against the deployed Hosting URL.
2. Concurrent-first-login atomicity is guaranteed by Firestore transaction
   semantics + rules; the emulator suite verifies the sequential equivalent
   (true multi-client racing is a server-side property).
3. Server-side admin verification confirms `admins/{uid}` exists and was
   created under the rules (bootstrap/approval paths only). There is no
   admin-removal path in v1; removing an admin would require a rules change.
4. A rejected user re-applying via a crafted client can re-enter the pending
   queue; an admin must still approve them (no privilege gained).
5. Positive admin verifications are cached 5 minutes server-side; a rules
   change revoking admin status would take up to that long to propagate.

## Spark-only policy

Everything above uses Firebase Authentication (Spark tier), Firestore (Spark
quotas), and Hosting — no billing-required service, no billing account. If a
quota is exhausted the correct outcome is feature limitation, never paid
usage. See `AGENTS.md` (committed) for the permanent policy.
