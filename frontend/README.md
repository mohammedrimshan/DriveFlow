# DriveFlow frontend

VAHAN Driving School is the public-facing brand. The landing page at `/` and sign-in page at `/login` were migrated from the Claude reference project. Sign-in uses the guarded backend Auth client and confirms identity through RTK Query. Student registration and password recovery remain pending.

## Development

The frontend uses React, strict TypeScript, Vite, pnpm 12.15.0, Tailwind CSS v4, and shadcn/ui with Radix. Use the Node.js version range pinned in [package.json](package.json), and retain the lockfile and strict 24-hour release-age policy in [pnpm-workspace.yaml](pnpm-workspace.yaml).

Run these commands from `frontend/`.

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm typecheck
pnpm lint
pnpm build
pnpm audit
```

Set `VITE_CLOUDINARY_CLOUD_NAME` from [the public configuration example](.env.example) before starting Vite or building the frontend. This value identifies the public image delivery cloud. The landing hero uses a dark background if the value is unavailable or the image request fails.

## Source layout

Use kebab-case filenames, PascalCase component names, and the `@/` alias for `src/`.

| Location | Responsibility |
| --- | --- |
| `src/app/` | Routes, loading and unavailable states, application providers, and the Redux store and typed hooks |
| `src/features/landing/` | VAHAN landing page, sections, and content |
| `src/features/auth/` | Sign-in page and client-side validation |
| `src/shared/` | Shared components, animations, public media delivery, route constants, messages, and utilities |
| `src/styles/` | Global design tokens and the scoped VAHAN public theme |
| `src/assets/` | Local logos and lane animation |

The fixed VAHAN theme is a permanent design decision for public, student, staff, and admin interfaces. The current VAHAN styles are scoped to the public pages. Theme switching and persistence are out of scope. React lazy loading splits the landing and sign-in routes, keeping form dependencies off the landing route. Motion uses `LazyMotion` and respects reduced-motion preferences. The viewport-triggered sign-in Lottie player preserves the lane's layout with a static poster while loading and under reduced motion. The lane animation was authored for DriveFlow because the reference asset's reuse rights could not be verified. The runtime logo uses lossless WebP with verified decoded pixel equivalence. The original reference PNG remains in `src/assets/logos/`.

Phase 4.1 completed the public Cloudinary foundation. The reusable image component delivers the BMW hero with versioned responsive URLs, browser format negotiation, eager loading, and high fetch priority. The hero uses a dark background if delivery fails. Logos and the sign-in animation remain local.

Phase 4.2 independently verified the Redux provider, store, and typed hooks using `@reduxjs/toolkit@2.16.0` and `react-redux@9.3.1`. The root state contains the two RTK Query reducers. Use `useAppDispatch`, `useAppSelector`, and `useAppStore` for shared client state as it is introduced. Keep form state in React Hook Form and component-specific interactions in React.

## Verified baseline

Independent terminal verification for the earlier performance optimization passed TypeScript, ESLint, the production build, frozen install, and the security audit. That baseline reduced entry JavaScript from **738.96 kB to 378.60 kB** and its gzipped size from **234.12 kB to 127.21 kB**. The Phase 4.2 implementation build measured **385.87 kB** entry JavaScript and **130.02 kB** gzipped. Production latency remains unmeasured.

## Auth session integration

Future login, logout, and account replacement must run through the store's `runAccountCacheTransition`, which invokes `runAuthSessionTransition`. It invalidates account-scoped requests, blocks new protected requests during the transition, and drains refresh before cookie writes. Login and logout have their own endpoint classification and can complete within the serialized transition. Subscribe to expiration events from the application layer for navigation and cache handling.

Generation checks cover protected responses and errors, including reads with refresh disabled, mutations, and replays. Confirmed expiration invalidates pending account requests. Only explicitly opted-in protected reads can replay. The backend rotates the refresh hash atomically and revokes the original versioned session through verified unexpired refresh claims, even if its refresh token has rotated. Browsers can process stale cookie headers independently of application response ownership.

## Upcoming implementation

Phase 4.5A and Phase 4.5B are approved with 27 HTTP tests passing. Phase 4.5C is independently verified with 14 RTK Query tests passing. Phase 4.6 adds a cold-client regression. The HTTP and RTK Query suites use mocked transport and disable dotenv loading. From `frontend/`, run:

```powershell
pnpm exec node --test tests/http-foundation.test.mjs
pnpm exec node --test tests/rtk-query.test.mjs
pnpm exec node --test tests/authentication.test.mjs
pnpm exec node --test tests/session-lifecycle.test.mjs
pnpm exec node --test tests/cross-tab-auth.test.mjs
```

The normal and registration API slices use the same Axios base-query implementation with independent clients and cache boundaries. Inject real endpoints into the appropriate slice as features are approved. Query results expose a validated success envelope with serializable data and normalized errors. Normal unused cache retention is 60 seconds and registration retention is zero. Automatic focus/reconnect refetch, polling, persistence and network retries are disabled by default.

Phase 4.6 loads Axios and the relevant guarded client when a query needs transport, while Redux and session coordination initialize synchronously. Cancellation and generation checks run before dispatch after the dynamic import. Entry JavaScript is 470.38 kB (157.30 kB gzipped), and public route JavaScript transfer is approximately 23 kB lower in local cold-load gzip browser checks. The first API operation incurs the client chunk load. Production latency remains unmeasured.

Use the store's `runAccountCacheTransition` for login, logout and replacement and `runRegistrationCacheTransition` for draft changes. They reset, abort and block affected cache operations before cookie changes and reopen only on successful authenticated/active-draft outcomes. Use independent reset functions for explicit invalidation. Mount session-specific screens only while that session is valid and read current-generation data. Use ephemeral Axios services for passwords, OTPs and CAPTCHA tokens so raw credentials never enter RTK Query arguments or Redux action metadata. Cache only necessary student information and use synthetic data with development DevTools.

### Phase 5.1 live verification

The ephemeral login service uses `runAccountCacheTransition` and then validates `GET /auth/me` through the CurrentUser cache entry. Login and identity must refer to the same active account. The sign-in page shows a temporary confirmation without displaying personal information. If identity retrieval fails, the account cache is cleared and the user must sign in again.

Phase 5.1 independent verification confirmed staff and student login, invalid-password feedback, HttpOnly SameSite=Lax cookies, no stored credentials and HTTP 200 from current-user after reload. Live mobile login remains deferred to Phase 7; explicit admin-role confirmation remains pending.

### Phase 5.2 session lifecycle verification

The application initializes the current-user query once per runtime and retains its subscription after restoration or login. During initialization the login form is withheld. Temporary failures offer a retry, and confirmed expiration clears the account cache. The Sign Out action uses the serialized account transition and confirms success only after the backend response. Failed logout offers retry while account data remains cleared.

Use the running backend at `http://localhost:5000/api/v1` and frontend at `http://localhost:5173` with an existing authorized test account in a fresh browser profile. Never copy cookie values or credentials into reports.

1. Sign in, reload the login page and verify the confirmation remains visible after more than 60 seconds.
2. In Application > Cookies, inspect names and attributes only. Development access and refresh cookies should be HttpOnly, SameSite=Lax, scoped to `/api/v1` and `/api/v1/auth`. Secure is enabled in production. Remove only the access cookie in the isolated test profile, then reload. Verify one successful refresh followed by current-user HTTP 200 and rotation of the refresh cookie without exposing its value.
3. Use an isolated authorized test client to verify that a previously rotated refresh credential is rejected. Keep the credential within that client session and record only HTTP status.
4. Use controlled request delay to verify refresh completes before sign-out dispatches. Confirm logout HTTP 200, absence of both authentication cookies, anonymous current-user HTTP 401 and an anonymous reload.
5. Verify browser storage and Redux action arguments contain no passwords or tokens, and restricted registration state is independent.

Phases 5.2 and 5.2A are completed and independently approved. The verified baseline is 168/168 backend automated tests, 59/59 frontend automated tests, 14/14 live backend security assertions and 7/7 final frontend regression assertions. An expired obsolete refresh JWT cannot revoke the session. A stolen unexpired obsolete refresh JWT can revoke only its original session and cannot obtain new credentials.

### Phase 5.3.2 cross-tab session coordination

Normal browser authentication requires Web Locks, a secure context and reliable shared storage. Use the canonical frontend origin (`http://localhost:5173` for local development). Protected transport uses shared locks and login, logout and refresh use exclusive locks. Release the shared transport lock before attempting refresh and the exclusive login lock before retrieving current-user identity. Lock acquisition times out after 30 seconds; queued protected requests support cancellation. The existing Axios destination guard, single-tab coordinator and separate RTK Query caches remain active.

The browser stores only versioned, non-sensitive coordination metadata under `driveflow:auth:v1`. BroadcastChannel notifies peers using a change type and sequence; storage events are a fallback. Each tab validates metadata and retrieves its own identity from the backend. No token, password, OTP, user ID, role, backend session ID or authentication payload enters the channel or storage. Ordinary refresh does not reset account data.

Tabs reconcile missed notifications on focus, visibility and page restoration. An interrupted login or refresh may require explicit sign-in. An uncertain logout requires explicit retry and prevents automatic refresh or login replacement until resolved. Missing browser capabilities produce a recoverable authentication limitation. Closing a tab or losing a network response does not guarantee that the backend abandoned the operation. Stale cookie writes remain possible after interrupted requests. Independent origins and browser profiles do not share coordination. Use the same exclusive boundary for future normal cookie-writing operations.

Registration sessions and cache are independent. Activation still returns `activated: true` and `loginRequired: true` without issuing normal authentication cookies. Live registration-session isolation is deferred to Phase 7.

Implementation verification passed 73/73 frontend tests, including the original 59 and 14 new deterministic cross-tab cases. TypeScript, ESLint, production build, frozen lockfile installation and supply-chain checks passed. The dependency audit reported no known vulnerabilities. Entry JavaScript measured 477.99 kB (159.79 kB gzipped), compared with the Phase 5.2 baseline of 471.60 kB (157.78 kB gzipped). The authentication lifecycle chunk measured 85.26 kB and the login route chunk 48.62 kB. The build remains below the existing JavaScript chunk warning threshold.

### Phase 5.3.5 final authentication verification

The current normal authentication implementation is complete. Independently supplied results confirm 168/168 backend automated tests, 73/73 frontend automated tests, 14/14 live backend security assertions and 7/7 frontend session lifecycle regression checks.

Live cross-tab verification passed login synchronization, logout synchronization, account identity switching, inactive-tab identity restoration, new-tab authentication restoration and independent browser-profile isolation. Concurrent refresh deduplication was verified.

Remaining limitations:

- Interrupted-refresh recovery is covered by automated tests and remains unconfirmed in live testing.
- Full Redux cache eviction and genuine suspended-tab recovery remain unverified independently in a live browser. Inactive-tab identity restoration has passed.
- Live registration-session isolation is deferred to Phase 7.
- Expired obsolete refresh-token revocation remains deferred under the existing strict refresh JWT expiry policy.
- Coordinated authentication requires supported browser APIs, reliable shared storage, a secure context and a canonical frontend origin.

1. Review and approve Phase 5.3.5 authentication verification documentation.
2. Implement protected routes and role-based layouts.
3. Integrate student self-registration.

RTK Query replaces the earlier TanStack Query plan and owns server state and API caching. Redux Toolkit serves shared client state. [Project status](../docs/PROJECT_STATUS.md) · [Architecture](../docs/ARCHITECTURE.md)
