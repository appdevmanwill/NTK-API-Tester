# FIREBASE SPARK ACCESS CONTROL — NTK API Tester

Implementation of Google-only authentication with first-user bootstrap
**Super Admin**, admin approval, and Super Admin role management — entirely on
Firebase Spark. Branch `firebase-spark-access-control`. **Deployed to Firebase
Hosting + firestore.rules on 2026-10-01 and acceptance-tested online** (see the
"Online acceptance" sections).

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

The first Google user to sign in becomes the INITIAL SUPER ADMIN. The claim
is one Firestore transaction writing both `system/accessBootstrap`
(`initialAdminUid`) and the creator's `admins/{uid}` record with
`role: 'super_admin'`. Security rules tie the two writes together with
`getAfter()` and only allow this while no bootstrap exists, so:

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

### Roles (SUPER ADMIN / ADMIN)

Two admin roles exist on top of the pending/rejected states:

- **Initial Super Admin** — the uid stored in
  `system/accessBootstrap.initialAdminUid`. Never hard-coded to an email; the
  bootstrap uid is authoritative. Permanently protected: no demote control in
  the UI, and the rules reject any role write targeting that uid (the
  bootstrap admin record itself is create-immutable).
- **Super Admin** — may approve/reject pending requests, promote Admin →
  Super Admin, and demote eligible Super Admins (never themselves, never the
  initial Super Admin).
- **Admin** — full NTK API Tester access, sees Admin Access, approves/rejects
  pending requests. Cannot promote, demote, or change role fields.

New approvals are always pinned to plain **admin** — the rules force
`role: 'admin'` on the approval path, so an approver can never attach a
privileged role. The first-user bootstrap transaction writes
`role: 'super_admin'`. Approval = transaction creating `admins/{uid}` (signed
`approvedBy: <admin uid>`) + deleting the pending request; chained approvals
remain covered by tests.

### Legacy production migration (backward compatible)

The production deployment predates the `role` field, so roles are **derived
first, materialized second**:

- Read path (`resolveAdminRole`): an explicit valid `role` field wins; a
  legacy record resolves to `super_admin` iff its uid equals
  `initialAdminUid`, otherwise plain `admin`. The same inference lives in the
  security rules (`isSuperAdmin()`), so there is **no lockout window** — the
  system behaves correctly before any record is touched.
- `materializeAdminRoles()` (run automatically when a Super Admin opens
  Admin Access) persists the derived roles as explicit `role` fields. It is
  idempotent, safe to re-run, non-destructive (rules permit only the
  role-management fields), skips the immutable bootstrap record, and rejects
  plain-admin callers. The rules also accept the role-less create shape on
  the approval path, so an older cached client approving during rollout
  keeps working.

## Firestore model

| Path | Written by | Content |
|---|---|---|
| `system/accessBootstrap` | bootstrap transaction (once) | `initialized`, `initialAdminUid`, `createdAt` |
| `admins/{uid}` | bootstrap / approval / Super Admin role change | safe identity + `status: approved`, `role`, `approvedAt`, `approvedBy`, (`promotedAt`, `promotedBy`, `updatedAt`) |
| `pendingAccess/{uid}` | the requesting user | safe identity + `status: pending`, `createdAt` |
| `rejectedAccess/{uid}` | admin rejection | safe identity + `status: rejected`, `rejectedBy`, `createdAt` |
| `profiles/{uid}` | the owner (approved admin) | `displayNameOverride` (≤60 chars or null), `avatarDataUrl` (data-URL ≤140k chars or null), `updatedAt` |

Never stored: Google/Firebase tokens, provider API keys, encryption keys,
passwords. **Quota discipline:** three carefully scoped listeners while an
admin is signed in (pendingAccess list → notification badge, admins list →
dashboard counts, own profile doc → live avatar); everything else is on-demand
`getDoc`/`getDocs`; writes only on sign-in/approval/role/profile events. A
rejected user re-submitting a request via a hand-crafted client would merely
re-appear in the admin's pending queue (rules allow self-create of own
pending record); they gain nothing until an admin approves.

## Security rules (`firestore.rules`)

Rules enforce authorization independently of the frontend. No
`allow read, write: if true` anywhere; every collection is create-only or
read-scoped:

- UNAUTHENTICATED: denied everywhere (emulator-verified).
- Authenticated unapproved: may create/read ONLY their own pending record
  (field-whitelisted via `hasOnly`, `status` and `createdAt == request.time`
  enforced); cannot read others' requests, admin records, or lists; cannot
  write any profile (even their own — profiles require approved admin).
- Admins (`exists(admins/{auth.uid})`, any role): may list/read pending +
  admins + profiles, and are the only writers of `admins/*` (approval path
  requires the target to have a pending request, signs `approvedBy` with the
  approver's uid, and pins `role` to `'admin'`), `rejectedAccess/*`, and
  pending deletions.
- Super Admins (explicit `role == 'super_admin'`, or the legacy bootstrap
  uid whose record has no explicit role yet) are the ONLY writers allowed to
  change roles, and only under all of these constraints (each emulator
  tested): never themselves; never the initial bootstrap uid; only the
  `role`/`promotedAt`/`promotedBy`/`updatedAt` fields; only a genuine
  promote (admin/legacy → super_admin), demote (super_admin → admin), or
  legacy materialization (role-less → admin); `promotedBy` must be the
  acting Super Admin; timestamps must be `request.time`.
- Bootstrap create rules require `getAfter()` proof that the SAME transaction
  creates both the marker naming the caller and the caller's approved record
  (with `role` `'super_admin'` when present).
- Malformed writes (smuggled `role` values, `idToken`, `approvedBy` on
  pending, wrong `status`, non-list role strings, forged `promotedBy`) are
  rejected (emulator-verified).
- Admin identity/approval fields are immutable — the ONLY permitted update
  to an admin record is the Super Admin role-management shape above. Records
  are never deleted.
- Profiles: owner-write only (must be an approved admin writing their own
  doc), shape/size validated (`displayNameOverride` ≤ 60 chars,
  `avatarDataUrl` a `data:image/(png|jpeg|webp);base64,` URL ≤ 140k chars);
  admins may read any profile so admin surfaces resolve the same avatar the
  owner sees.

## Route protection (frontend)

`AuthGate` wraps the entire `BrowserRouter` **only in hosted deployments**
(hostname ends `.web.app`/`.firebaseapp.com`). Protected content renders
only after Firestore confirms an approved admin record (either role);
pending/rejected users see waiting/locked screens regardless of the URL
entered, and the checking state prevents protected-content flash. Direct URL
entry cannot bypass the gate because routes never mount without an admin
role. A PENDING user additionally watches their own `admins/{uid}` doc live,
so the moment an admin approves them the gate swaps to the application
without a manual refresh. Local dev/preview builds contain no Firebase code
at all (lazy chunks).

## Session context (authorized state)

`SessionProvider` mounts inside the gate once a user is authorized and owns
exactly three scoped Firestore listeners (cleaned up automatically at
sign-out because the gate unmounts its children):

1. `pendingAccess` collection — the notification bell badge/dropdown and the
   Dashboard pending count update the moment a request arrives or is
   resolved (no polling, no duplicate listeners);
2. `admins` collection — Dashboard role counts (Pending/Admins/Super
   Admins/Approved Users) and Admin Access headings stay current across
   approvals/promotions/demotions;
3. `profiles/{own uid}` — the signed-in user's custom avatar and display
   name update live everywhere.

## Notifications (bell)

The top-right bell is a real feature for approved admins: a numeric badge
shows the exact pending-request count (0 → no badge), and the dropdown lists
each request (resolved avatar, name, Google email, date, Pending status)
with **Approve / Reject** actions that run the SAME secure transactions as
Admin Access, plus "View all" → Admin Access. Counts only change after
Firestore confirms — nothing is faked optimistically. Zero-pending state
shows "No pending access requests." and the bell still opens. Both top-bar
dropdowns (bell, profile) close on outside click and Escape, keep one-open
coordination, stay inside the viewport, and are keyboard/ARIA accessible.

## Profile, roles in UI, avatars

- **Profile menu** (top-right avatar): identity header (resolved avatar,
  display name, Google email, application role) with My Profile / Change
  Avatar / Manage Google Account (opens `myaccount.google.com` with
  `noopener,noreferrer`) / Sign Out. **No password controls anywhere** —
  Google Sign-In only; Google manages passwords.
- **My Profile modal**: photo, display name (with application-only override,
  ≤ 60 chars), read-only Google email, role (incl. "Initial Super Admin"),
  Approved status/date, and the build stamp.
- **Custom avatar** (Spark-compatible — Firestore, NOT Cloud Storage):
  client pipeline validates type (PNG/JPEG/WebP) and source size (≤ 8 MB),
  center-crops, downscales to 256×256, encodes WebP/JPEG within a ~100 KB
  budget, and persists only that small data URL to `profiles/{uid}`. Rules
  re-validate shape/size/encoding.
- **Centralized avatar resolver** (priority: custom avatar → Google photo →
  initials) is used consistently in the top bar, profile menu, My Profile,
  Admin Access, and the notification dropdown.

## Admin Access page

Organized into **Pending Requests** (Approve/Reject), **Admins** (role chip;
Super Admin viewers get a confirmed **Promote to Super Admin** action), and
**Super Admins** (the initial bootstrap account shows "Initial Super Admin"
with no demote control; other Super Admins can be demoted by another Super
Admin, with confirmation; nobody can demote themselves). Promotion and
demotion confirmations state exactly what will change. A Super Admin visit
also runs the idempotent legacy role materialization.

## Sidebar / dashboard / backend status

- The sidebar promotional block ("AI made simple / All your providers in one
  place") is removed; navigation owns the full sidebar height, scrolls
  internally on unusually short displays, and the mobile drawer/bottom-nav
  remain functional. The Dashboard hero watermark was removed too, so that
  copy no longer appears anywhere.
- The Dashboard shows an **Access Management** summary (Pending Requests —
  clickable → Admin Access, Admins, Super Admins, Approved Users) driven by
  real Firestore state via the session listener.
- The sign-in card's backend status is truthful: reachable-but-401 shows
  "Local backend: ready — connects after you sign in" (auth working as
  designed); only actual network failure shows "offline". Signed-in admins
  operate the backend normally (200s).

## PWA update strategy

The service worker uses **network-first navigation** (a redeploy is picked up
on the next load; hashed assets stay cache-first) and a new worker activates
promptly. The page then shows a one-time "Update available — Reload" prompt;
the reload happens ONLY on the user's click (controller-change guarded — no
reload loops), and registration re-checks on tab focus. Each build is
stamped (`__BUILD_TIME__`, shown in My Profile) so online acceptance can
prove it is testing the newest deployed bundle.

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
record (pending, rejected, unknown) → **403**; approved admin (either role —
admin or super_admin) → **allowed**; any verification infrastructure failure
(network, unexpected Firestore status) → **503, fail closed**. Role
differences never affect normal API access — role management privilege lives
only in the Firestore rules layer. Positive admin results are cached 5
minutes (quota discipline); negatives are never cached, so approvals take
effect on the user's next request.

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
- **First-user bootstrap**: trotipac became the initial Super Admin
  atomically (the bootstrap account, now permanently protected under the
  role model);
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

### Browser Local Network Access gate (context-dependent)

The hosted HTTPS page fetching the local backend (`http://127.0.0.1:3001`)
is subject to Chrome's Private Network Access / Local Network Access
enforcement (Chrome 154 in testing) **on browsers/profiles that have not
granted the per-site permission**. Verified experience:

- In the BrowserOS Neo sessions used for both online acceptance passes,
  loopback fetches from the hosted page reached the backend (real 401/200
  HTTP responses) with no permission step — that environment's profiles are
  not gated.
- In a stock desktop Chrome that has not granted the permission, requests
  fail with `net::ERR_FAILED` until the owner clicks Chrome's one-time
  "allow local network" prompt (automation cannot press it).

The server side is proven correct (preflight, headers, 401/403/200 logic all
verified by direct probes and by live hosted-page calls). The sign-in card
reports the backend truthfully either way — "ready — connects after you sign
in" when reachable-but-unauthenticated, "offline" only for genuine network
failure. No security is weakened to work around the gate (no wildcard CORS,
no disabled browser security, no Blaze-dependent proxying), and the full
hosted→local data path is machine-verified by the emulator suites against
the same rules and the same middleware deployed here.

## Testing

Exact counts from test-runner output (completion pass — roles, notifications,
profile/avatar, sidebar, PWA — branch `firebase-spark-access-control`):

| Suite | Command | Tests |
|---|---|---|
| Typecheck (all packages) | `npm run typecheck:all` | 0 errors |
| Shared | `npm run test:shared` | 24 passed |
| Server unit (incl. token + admin-membership middleware tests) | `npm run test:unit` | 267 passed |
| Client unit (access decisions, role model, avatar validation, API base) | `npm run test:client` | 28 passed |
| Integration | `npm run test:integration` | 64 passed |
| Migration | `npm run test:migration` | 25 passed |
| Access-control + backend-authorization emulator suites (real SDK + real rules) | `npm run test:access` | 34 passed |
| Responsive (incl. sidebar promo-removal + full-menu-fit + drawer tests) | `npm run test:responsive` | 311 passed |
| Onboarding | `npm run test:onboarding` | 8 passed |

**Unique total: 761 automated checks** (suites run disjoint files through
separate runners; no test is counted twice).

New coverage in this pass: the full role matrix (bootstrap→super_admin,
legacy inference, approval pins admin, super promotes, plain admin cannot
promote, no self-promotion, pending/rejected cannot promote, initial Super
Admin cannot be demoted, eligible demotion, malformed roles rejected, role
smuggling rejected, roles persist after refresh), the legacy migration
(idempotent, plain-admin rejected, no lockout window before materialization),
profile documents (owner-write only, oversized/malformed avatars rejected,
admin read for avatar resolution), notification badge data source (exact
pending counts through approve/reject), and the sidebar regressions (promo
text absent, full menu top-to-bottom at xl, internal scroll on short
viewports, mobile drawer complete). Emulator identities use Auth-emulator
email/password accounts purely as uid holders; production sign-in remains
Google-only.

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

## Online acceptance — completion pass (deployed 2026-10-01, roles build)

Deployed from `firebase-spark-access-control` (build stamped
**10/1/2026, 8:40:24 PM**, verified live in the deployed My Profile footer —
proving the tested page ran the newest bundle). All testing through
https://ntk-api-tester.web.app with BrowserOS Neo, real Google sessions:

- **Legacy production migration:** with NO data writes, the two existing
  production records resolved correctly on first load — trotipac (bootstrap
  uid) as **Initial Super Admin**, feaiccws as **Admin** — exactly the
  derived-first design; no lockout, no re-registration.
- **Session A (trotipac):** "Role: Initial Super Admin" chip with no demote
  control anywhere; notification bell opens with "No pending access
  requests." (0-pending = no badge); profile dropdown shows identity, role,
  My Profile / Change Avatar / Manage Google Account / Sign Out; Dashboard
  Access Management counts live (Pending 0, Admins 1, Super Admins 1,
  Approved 2).
- **Session B (feaiccws) as plain Admin:** "you / Role: Admin" with NO
  promotion controls rendered (and rules + service block crafted writes —
  emulator-verified).
- **Live promotion:** Session A clicked Promote → confirmation dialog
  ("Promote Futureeternal AI to Super Admin? Super Admins can manage
  administrator roles and access approvals.") → confirmed → Admin Access
  moved feaiccws to Super Admins (2) / Admins (0), Dashboard counts updated
  automatically via the listener, Session B's profile chip and Admin Access
  showed **Super Admin** after refresh, with permission propagation.
- **Custom avatar:** harmless local test PNG uploaded through My Profile →
  client pipeline persisted a WebP data URL → header avatar updated LIVE in
  the same session, **persisted after reload**, and Admin Access in the
  OTHER session resolved the same custom avatar (trotipac still showing his
  Google photo — priority order confirmed).
- **Backend status wording (signed out):** reachable-but-unauthenticated →
  "Local backend: ready — connects after you sign in"; true unreachable
  (via the app's own local-API override to a dead port, then cleared) →
  "Local backend: offline — start NTK API Tester on this computer".
- **Sidebar:** promotional block gone everywhere (also the Dashboard hero
  watermark), full menu top-to-bottom (dev-mode regression tests + live).
- **Not live-tested (no third real Google account exists in the BrowserOS
  Neo profiles — the chooser offers only feaiccws):** a third account
  producing a live PENDING notification (badge increase, dropdown row) and
  a second promote/demote round-trip by Session B. Both are covered by the
  emulator suites against the same rules; the bell's 0-pending rendering
  and dropdown were verified live. No fake production identity was created,
  per policy.

Firebase remained **Spark** throughout ("Billing plan: Spark" console-
verified after deploy; no billing-required service touched).

## Known limitations

1. AuthGate/AdminAccess/bell/profile screens are hosted-only, so Playwright
   local-mode specs cannot exercise them; the authorization DATA layer is
   covered by the emulator suites (real SDK + real rules) and the UI flows
   are verified live against the deployed Hosting URL with BrowserOS Neo.
2. Concurrent-first-login atomicity is guaranteed by Firestore transaction
   semantics + rules; the emulator suite verifies the sequential equivalent
   (true multi-client racing is a server-side property).
3. Server-side admin verification confirms `admins/{uid}` exists and was
   created under the rules (bootstrap/approval paths only). There is no
   admin-removal path; removing an admin would require a rules change
   (deliberate: create-only lifecycle prevents silent lockouts).
4. A rejected user re-applying via a crafted client can re-enter the pending
   queue; an admin must still approve them (no privilege gained).
5. Positive admin verifications are cached 5 minutes server-side; a rules
   change revoking admin status would take up to that long to propagate.
6. The desktop header search input remains a passive control (typing does
   not filter) — pre-existing, outside this pass's scope; "Test All" in the
   header now runs the real lightweight test action.
7. Live third-account pending-notification testing depends on a third real
   Google account being available in a BrowserOS Neo profile; if absent,
   emulator coverage stands in (see the completion-pass report for what was
   actually verified online).

## Spark-only policy

Everything above uses Firebase Authentication (Spark tier), Firestore (Spark
quotas), and Hosting — no billing-required service, no billing account. If a
quota is exhausted the correct outcome is feature limitation, never paid
usage. See `AGENTS.md` (committed) for the permanent policy.
