# NTK API Tester v1.1.0 — Firebase Spark Edition

The completed Firebase/web edition of NTK API Tester: a private, Google-only
deployment with Super Admin access control, running entirely on Firebase's
free Spark plan, with the local Express + SQLite + encrypted provider-key
vault fully retained.

## Highlights

- **Firebase Spark deployment** — Hosting + Authentication + Firestore only;
  no Blaze, no billing account, no billing-required services, ever.
- **Google Sign-In only** — no passwords anywhere; Google manages them.
- **First-user Initial Super Admin bootstrap** — the first Google account to
  sign in becomes the Initial Super Admin atomically (Firestore transaction
  + security rules); identified by the bootstrap UID, never a hard-coded
  email, and permanently protected against demotion.
- **Admin approval workflow** — later accounts land on a Pending screen;
  approved admins approve or reject requests from the Admin Access page.
- **Admin → Super Admin promotion** — Super Admins promote eligible admins
  (confirmed dialog) and demote eligible Super Admins; the Initial Super
  Admin can never be demoted. Plain admins get full app access but no role
  controls. Every role transition is enforced by Firestore Security Rules
  independent of the UI.
- **Pending-access notifications** — a real notification bell with an exact
  pending-count badge, a dropdown listing each request (avatar, name, email,
  time) with Approve/Reject actions using the same secure transactions, and
  "View all" navigation. Live updates via one scoped Firestore listener.
- **Dashboard access-management counts** — Pending Requests, Admins, Super
  Admins, Approved Users — real Firestore state, updating automatically.
- **Functional profile menu** — identity, application role, My Profile
  (with application-only display-name override), Manage Google Account
  (noopener), Sign Out.
- **Custom Spark-compatible avatars** — client-side pipeline (validate →
  center-crop → 256×256 → WebP/JPEG ≤ ~100 KB) persisted to a
  rules-validated `profiles/{uid}` Firestore document; one centralized
  resolver (custom avatar → Google photo → initials) used everywhere.
- **Sidebar space improvement** — the promotional block and the dashboard
  hero watermark are removed; navigation owns the full sidebar height and
  scrolls internally on short displays; mobile drawer intact.
- **Truthful local-backend status** — the sign-in card distinguishes
  "ready — connects after you sign in" (reachable, auth required) from
  "offline" (real network failure).
- **Local architecture retained** — local Express backend (loopback-only,
  strict origin allowlist, Firebase ID-token verification + approved-admin
  authorization), SQLite storage, encrypted provider-key vault, and all
  provider integrations. Provider API keys never leave the owner's machine.

## Testing

- **761 unique automated checks** across typecheck, shared, server unit,
  client unit, integration, migration, access-control/rules emulator suites
  (real SDK + real Firestore rules), responsive Playwright, and onboarding.
- **Online acceptance with BrowserOS Neo** on the live deployment
  (https://ntk-api-tester.web.app): real Google authentication, pending →
  approval → admin flow, live Admin → Super Admin promotion with count
  propagation, custom-avatar persistence across sessions, truthful backend
  status wording, and sidebar verification against the deployed build.

## Known limitations

- A live third-account pending-notification event requires a third real
  Google account; it is covered by the emulator suites (the bell's
  zero-pending state was verified live).
- Chrome's Local Network Access gate may require a one-time per-site
  permission for the hosted page to reach the local backend on some
  browsers/profiles; the server side is fully verified and the UI reports
  backend state truthfully.
- Admin records have no removal path by design (create-only lifecycle);
  removing an admin would require a rules change.
- The desktop header search input is a passive control (pre-existing).

## Security

No credentials, tokens, provider keys, or runtime databases are committed
or bundled. Only Firebase's public web configuration appears in the client
bundle. Firestore rules deny-by-default with strict field allowlists; the
local backend fails closed (401/403/503).
