# FIREBASE SPARK ACCESS CONTROL — NTK API Tester

Implementation stage: Google-only authentication with first-user bootstrap
admin and admin approval, entirely on Firebase Spark. Implemented on branch
`firebase-spark-access-control`. **Not deployed in this stage.**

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

## Local backend token verification

`packages/server/src/services/firebase-token-verifier.ts` verifies Firebase
ID tokens **standards-based** (RS256 against Google's public
`securetoken@system.gserviceaccount.com` JWK set; issuer/audience/expiry/
subject checks) — no Admin SDK, no service account, no secrets, fully
Spark-compatible. The client attaches `Authorization: Bearer <ID token>` to
every API call in hosted mode.

`packages/server/src/middleware/require-firebase-auth.ts` enforces it for
requests whose `Origin` is a Firebase Hosting origin (always) or for ALL
requests when `NTK_REQUIRE_FIREBASE_AUTH=true`. Vite dev/preview origins and
non-browser (origin-less) clients keep the existing local trust model, so
existing automated tests are unaffected. Verification failures fail closed
(401 / 503).

Note: the middleware verifies *a valid authenticated Google identity of this
project*. ADMIN-status enforcement lives in the Firestore rules + gate; full
server-side admin lookup would need the Admin SDK (optional future
enhancement, still Spark-compatible if a local service-account file is used,
kept gitignored).

## Hosted → local architecture (unchanged from previous stage)

Hosted frontend on Firebase Hosting calls the local Windows Express backend
over loopback (`http://127.0.0.1:3001`) with strict origin allowlisting,
Private Network Access preflight consent (`Access-Control-Allow-Private-Network:
true` only for allowlisted origins), and now the Bearer ID token. CSRF-safe
(credentials in a header, not cookies; no wildcard CORS ever).

## Testing

| Suite | Command | Result |
|---|---|---|
| Typecheck (all packages) | `npm run typecheck:all` | 0 errors |
| Server unit (incl. 22 new token-middleware tests + updated CORS) | `npm run test:unit` | 261 passed |
| Shared | `npm run test:shared` | 24 passed |
| Client unit (access decisions) | `npm run test:client` | 10 passed |
| Integration | `npm run test:integration` | 5 files passed |
| Migration | `npm run test:migration` | 25 passed |
| **Access-control emulator suite** (real SDK + real rules) | `npm run test:access` | 10 passed |
| Responsive (local mode, unchanged UI) | `npm run test:responsive` | 306 passed |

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

1. **Not deployed.** Hosting still serves the previous stage's bundle; these
   changes go live at the next authorized deploy (rules deploy included).
2. AuthGate/AdminAccess screens are hosted-only, so Playwright local-mode
   specs cannot exercise them; they are covered by the emulator suite and
   will be verified live at deploy time.
3. Concurrent-first-login atomicity is guaranteed by Firestore transaction
   semantics + rules; the emulator suite verifies the sequential equivalent
   (true multi-client racing is a server-side property).
4. Server-side token verification confirms identity, not admin status
   (documented above).
5. A rejected user re-applying via a crafted client can re-enter the pending
   queue; an admin must still approve them (no privilege gained).

## Spark-only policy

Everything above uses Firebase Authentication (Spark tier), Firestore (Spark
quotas), and Hosting — no billing-required service, no billing account. If a
quota is exhausted the correct outcome is feature limitation, never paid
usage. See `AGENTS.md` (committed) for the permanent policy.
