# DriveFlow frontend

VAHAN Driving School is the public-facing brand. The landing page at `/` and sign-in page at `/login` were migrated from the Claude reference project. Sign-in uses the guarded backend Auth client, confirms identity through RTK Query and redirects to the authorized role dashboard. Student, Staff and Super Admin dashboard shells are implemented. Student registration and password recovery remain pending.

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
| `src/app/` | Nested routes, role layouts, reusable dashboard shell, navigation, application states, providers, Redux store and typed hooks |
| `src/features/landing/` | VAHAN landing page, sections, and content |
| `src/features/auth/` | Sign-in, lifecycle, authenticated-user selectors, guards, Auth services and intended-route validation |
| `src/features/students/`, `staff/`, `admin/` | Role-specific minimal dashboard pages |
| `src/shared/` | Shared components, animations, media delivery, HTTP and RTK Query infrastructure, account constants, route policies, messages and utilities |
| `src/styles/` | Global design tokens and the scoped VAHAN theme |
| `src/assets/` | Local logos and lane animation |

The fixed VAHAN theme is a permanent design decision for public, student, staff, and admin interfaces. The scoped token wrapper applies across public and protected routes and the mobile dashboard drawer. Theme switching and persistence are out of scope. React lazy loading splits landing, login, guards, role layouts and dashboard pages, keeping form dependencies off the landing route. Motion uses `LazyMotion` and respects reduced-motion preferences. The viewport-triggered landing and sign-in Lottie player preserves the lane's layout with a static poster while loading and under reduced motion. The lane animation was authored for DriveFlow because the reference asset's reuse rights could not be verified. The runtime logo uses lossless WebP with verified decoded pixel equivalence. The original reference PNG remains in `src/assets/logos/`.

Phase 4.1 completed the public Cloudinary foundation. The reusable image component delivers the BMW hero with versioned responsive URLs, browser format negotiation, eager loading, and high fetch priority. The hero uses a dark background if delivery fails. Logos and the sign-in animation remain local.

Phase 4.2 independently verified the Redux provider, store, and typed hooks using `@reduxjs/toolkit@2.16.0` and `react-redux@9.3.1`. The root state contains the two RTK Query reducers. Use `useAppDispatch`, `useAppSelector`, and `useAppStore` for shared client state as it is introduced. Keep form state in React Hook Form and component-specific interactions in React.

## Verified baseline

Independent terminal verification for the earlier performance optimization passed TypeScript, ESLint, the production build, frozen install, and the security audit. That baseline reduced entry JavaScript from **738.96 kB to 378.60 kB** and its gzipped size from **234.12 kB to 127.21 kB**. The Phase 4.2 implementation build measured **385.87 kB** entry JavaScript and **130.02 kB** gzipped. Production latency remains unmeasured.

## Auth session integration

Future login, logout, and account replacement must run through the store's `runAccountCacheTransition`, which invokes `runAuthSessionTransition`. It invalidates account-scoped requests, blocks new protected requests during the transition, and drains refresh before cookie writes. Login and logout have their own endpoint classification and can complete within the serialized transition. Subscribe to expiration events from the application layer for navigation and cache handling.

Generation checks cover protected responses and errors, including reads with refresh disabled, mutations, and replays. Confirmed expiration invalidates pending account requests. Only explicitly opted-in protected reads can replay. The backend rotates the refresh hash atomically and revokes the original versioned session through verified unexpired refresh claims, even if its refresh token has rotated. Browsers can process stale cookie headers independently of application response ownership.

## Frontend implementation and regression tests

Phase 4.5A and Phase 4.5B are approved with 27 HTTP tests passing. Phase 4.5C is independently verified with 14 RTK Query tests passing. Phase 4.6 adds a cold-client regression. The HTTP and RTK Query suites use mocked transport and disable dotenv loading. From `frontend/`, run:

```powershell
pnpm exec node --test tests/http-foundation.test.mjs tests/rtk-query.test.mjs tests/authentication.test.mjs tests/session-lifecycle.test.mjs tests/cross-tab-auth.test.mjs tests/route-policy.test.mjs tests/auth-guards.test.mjs tests/dashboard-layouts.test.mjs tests/auth-navigation.test.mjs
```

The normal and registration API slices use the same Axios base-query implementation with independent clients and cache boundaries. Inject real endpoints into the appropriate slice as features are approved. Query results expose a validated success envelope with serializable data and normalized errors. Normal unused cache retention is 60 seconds and registration retention is zero. Automatic focus/reconnect refetch, polling, persistence and network retries are disabled by default.

Phase 4.6 loads Axios and the relevant guarded client when a query needs transport, while Redux and session coordination initialize synchronously. Cancellation and generation checks run before dispatch after the dynamic import. Entry JavaScript is 470.38 kB (157.30 kB gzipped), and public route JavaScript transfer is approximately 23 kB lower in local cold-load gzip browser checks. The first API operation incurs the client chunk load. Production latency remains unmeasured.

Use the store's `runAccountCacheTransition` for login, logout and replacement and `runRegistrationCacheTransition` for draft changes. They reset, abort and block affected cache operations before cookie changes and reopen only on successful authenticated/active-draft outcomes. Use independent reset functions for explicit invalidation. Mount session-specific screens only while that session is valid and read current-generation data. Use ephemeral Axios services for passwords, OTPs and CAPTCHA tokens so raw credentials never enter RTK Query arguments or Redux action metadata. Cache only necessary student information and use synthetic data with development DevTools.

### Phase 5.1 live verification

The ephemeral login service uses `runAccountCacheTransition` and then validates `GET /auth/me` through the CurrentUser cache entry. Login and identity must refer to the same active account. Phase 6.5 replaced the earlier temporary confirmation with automatic role-based navigation from the guest guard. If identity retrieval fails, the account cache is cleared and the user must sign in again.

Phase 5.1 independent verification confirmed staff and student login, invalid-password feedback, HttpOnly SameSite=Lax cookies, no stored credentials and HTTP 200 from current-user after reload. Super Admin login was subsequently verified in Phase 6.6. Live verified-mobile login remains deferred to Phase 7.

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

The current normal authentication implementation is complete. The historical Phase 5.3.5 independently supplied results confirmed 168/168 backend automated tests, 73/73 frontend automated tests, 14/14 live backend security assertions and 7/7 frontend session lifecycle regression checks.

Live cross-tab verification passed login synchronization, logout synchronization, account identity switching, inactive-tab identity restoration, new-tab authentication restoration and independent browser-profile isolation. Concurrent refresh deduplication was verified.

Remaining limitations:

- Interrupted-refresh recovery is covered by automated tests and remains unconfirmed in live testing.
- Full Redux cache eviction and genuine suspended-tab recovery remain unverified independently in a live browser. Inactive-tab identity restoration has passed.
- Live registration-session isolation is deferred to Phase 7.
- Expired obsolete refresh-token revocation remains deferred under the existing strict refresh JWT expiry policy.
- Coordinated authentication requires supported browser APIs, reliable shared storage, a secure context and a canonical frontend origin.

### Phase 6 protected routing and dashboard layouts

Phases 6.1–6.6 are approved. The implemented route groups are:

| Access | Routes |
| --- | --- |
| Public | `/`, `/students/register` |
| Guest-only | `/login`, `/forgot-password` |
| Student | `/student`, `/student/dashboard` |
| Staff | `/staff`, `/staff/dashboard` |
| Super Admin | `/admin`, `/admin/dashboard` |

The parent role routes redirect to their own dashboards. `/unauthorized` and unmatched routes provide safe return navigation. Public account links expose the current authenticated role's dashboard or the sign-in route. The registration and password recovery routes remain placeholders with their original independent registration and guest-only policies respectively.

`src/shared/config/route-authorization.ts` defines the exhaustive role-to-dashboard mapping and the authorization policy for registered routes. `AuthGuard` requires a valid active identity in the confirmed generation. `GuestOnlyGuard` preserves the login form outlet during its own pending submission and redirects on confirmed authentication. `RoleGuard` enforces strict separation of Student, Staff and Super Admin routes. All five verification statuses permit active Student dashboard access. Feature-specific permissions remain subject to approved business and backend rules. Frontend authorization protects the UI, while backend authentication and authorization remain authoritative for API access.

Only registered and authorized intended destination identifiers can be restored from router state. Login and logout navigation uses replace semantics, clears consumed state and falls back to the current role's dashboard when the destination is invalid. Confirmed logout discards obsolete intent and returns to login. Uncertain logout keeps the recovery action available. Guards re-evaluate session expiry, restored browser history and cross-tab account changes using the existing lifecycle and RTK Query identity selector, without initiating additional current-user requests.

The reusable dashboard shell under `src/app/layouts/` uses nested Outlets, role-specific navigation, actual account contact and status details, existing sign-out service, responsive sidebar and mobile Radix dialog drawer. Authenticated outlets and the shell are keyed by account generation to reset obsolete UI state during account replacement and preserve state during ordinary refresh. Keyboard focus management, active-link semantics, a skip link, reduced-motion support and the fixed VAHAN theme remain in place. The dashboards are minimal account overviews. Business modules are deferred.

### Phase 6.7 final verification

The developer independently confirmed 120/120 frontend tests, TypeScript, ESLint, production build and all 14 live browser scenarios. Phase 6.7 separately reran the frontend tests, typecheck, lint and production build successfully. Codex recorded the developer-supplied live results without independently running the browser scenarios.

The live checks covered anonymous protected-route access, Super Admin, Staff and Student login and dashboards, cross-role access rejection, guest-only enforcement, session restoration after reload, intended-route restoration, logout and browser Back security, cross-tab logout, cross-tab account replacement, mobile responsiveness and accessibility, failed login and form-state preservation, and production-build routing. All 14 passed with the following scope limitations:

- One dashboard destination per role means the live intended-route result cannot distinguish restoration from default navigation. Automated resolver tests cover the policy.
- Super Admin represented live guest-only route enforcement. Access-token recovery used deletion of the access cookie to simulate expiry rather than waiting for natural expiry.
- Cross-tab account replacement used sequential logout and login. Direct atomic replacement remains unverified live.
- Mobile checks used Chrome device emulation on the shared Staff dashboard shell. Keyboard checks cover a limited part of accessibility verification.
- Production-build routing was checked through local Vite preview. Production hosting, HTTPS, secure-cookie configuration, SPA fallback and real-world performance remain unverified.
- The previously documented interrupted-refresh, full Redux eviction, genuine suspended-tab, expired obsolete refresh-token and live registration-isolation limitations still apply.

### Phase 6.7 bundle review

The production build reproduced the developer-confirmed Phase 6.5 measurements.

| Asset | Size | Gzip |
| --- | ---: | ---: |
| Entry JavaScript | 483.62 kB | 161.40 kB |
| Login route | 47.54 kB | 16.97 kB |
| Authentication lifecycle | 85.72 kB | 25.04 kB |
| Dashboard shell | 34.77 kB | 12.17 kB |
| CSS | 46.83 kB | 9.10 kB |

The entry exceeds the preferred 450 kB target by 33.62 kB. The existing 500 kB chunk warning threshold remains unchanged. Build output alone cannot establish acceptable user-perceived performance.

An additional in-memory Vite build with dotenv loading disabled and output writing disabled inspected module and source-map metadata. The entry was approximately 482.84 kB in that analysis and had no external static JavaScript chunk imports. Estimated attribution of minified entry bytes included React DOM 206.5 kB, Motion-related packages 83.8 kB, Redux Toolkit 61.5 kB, React Router 38.3 kB and `cn` 26.0 kB. These are approximate source-map allocations, not independently removable or gzip-compressed package sizes.

The same analysis estimated the following unique static JavaScript chunk closures, including the entry, route, authentication lifecycle and normal Auth client. The gzip column sums independently compressed chunks and excludes conditional refresh, deferred Lottie, CSS, fonts and media. These estimates are not measured browser network traffic.

| Modeled route load | Chunks | Raw | Gzip |
| --- | ---: | ---: | ---: |
| Landing plus authentication restoration | 13 | 692.23 kB | 230.99 kB |
| Login plus authentication restoration | 15 | 698.04 kB | 233.82 kB |
| Student dashboard plus authentication restoration | 20 | 688.20 kB | 230.19 kB |

The entry statically imports React and React DOM, React Router, Redux and the two API slices, the shared browser session coordinator, Motion's `domAnimation` and the shared UI button. The guard, layout and dashboard chunks are already lazy. The root provider triggers lifecycle loading on initialization. The Zod-heavy lifecycle and lazy Axios transport are loaded for authenticated identity checks, including when visiting public pages. The Lottie player (180.38 kB, 50.57 kB gzipped in the regular production build) remains behind the viewport-triggered boundary.

Recommended candidates for a separately approved optimization phase:

- Evaluate public-route-scoped or deferred Motion features first. The entry attribution of roughly 83.8 kB indicates room to investigate the 33.62 kB target gap. A route-scoped provider could reduce dashboard startup cost while public routes still need their animation features. Validate entrance timing, layout, reduced motion and cold-load transfer before claiming savings.
- Investigate the shared Button and `cn` import chain. The class-merging implementation contributes roughly 26.0 kB to the entry, including through eager unavailable-page UI. Shifting required code to another eagerly requested chunk offers little startup benefit. Preserve Tailwind class-conflict semantics, Shadcn behavior and visual regression coverage.
- Assess whether the RTK Query React adapter generates unused code in the current phase, since current identity uses dispatch and selectors. Any change must preserve both independent API reducers, middleware, cancellation, cache ownership, typed hooks and planned feature-query integration. Redux and React runtime sizes are largely shared startup costs. Potential savings require measurement.
- Retain lazy dashboard, Axios and Lottie boundaries. Inspect initial identity schema and transport work for opportunities without weakening response validation or session coordination. A real browser cold/warm cache comparison should include requests, transferred bytes, parse/execute cost, visual metrics and authentication restoration latency.

A separate optimization phase is justified before substantial additional frontend modules grow the bundle. No optimization implementation, dependencies or application code changed during Phase 6.7. The latest verified entry is 483.62 kB (161.42 kB gzipped), and optimization remains deferred until separately approved.

### Post-merge status

Frontend Phase 6 (6.1–6.7) and Git Milestone 4 are complete and merged into `develop` through PR #6 at commit `2e913a252b40d333ab6a246d9f88095ee9195ec4`. The developer completed post-merge verification on December 19, 2026. Frontend regression tests passed 120/120, backend unit tests passed 126/126 and backend integration tests passed 42/42, totaling 288/288. Frontend TypeScript, ESLint and production build and all backend TypeScript checks and production build passed. The development backend ran on port 5000 after resolving a `NODE_ENV` issue through PowerShell configuration without source changes. The developer confirmed `GET /api/v1/health` returned HTTP 200 with `success=true`, `server=UP`, and `database=CONNECTED`. Git verification at that baseline recorded a clean working tree, passing whitespace check and synchronized local and remote `develop` with 0 commits ahead or behind. See the [post-merge verification record](../docs/PROJECT_STATUS.md#git-milestone-4--post-merge-verification).

Phase 7.3A revised SMS OTP infrastructure is complete and approved, with Git Milestone 5 in progress. The developer confirmed all 26 consolidated verification steps, including 120/120 frontend regression tests, TypeScript, ESLint and production build. The expected complete backend and frontend regression inventory is 544 tests. The individual final backend count summaries were outside the supplied excerpt. See the [verification record](../docs/PROJECT_STATUS.md#phase-73a-otp-infrastructure-completion).

The revised direction is mobile-only student registration with mandatory mobile OTP verification, a read-only verified mobile, a unified personal details, address and course package form, password confirmation and CAPTCHA. Student-facing API responses and client storage must exclude course prices. The backend owns historical price snapshots, full-payment confirmation and admission approval. Students may log in after registration and use a restricted dashboard until approval. These workflows await their respective backend and frontend phases. Preserve credential-free storage and the independent registration/session cache boundaries.

Phase 7.3B production 2Factor SMS integration, Phase 7.4 course package backend, Phase 7.5 mobile-first registration backend and Phase 7.6 admission/payment approval backend precede Phase 7.7 student registration frontend. Phase 7.8 covers the pending student dashboard, followed by the Super Admin course-management and Staff admission-management frontend phases. Password recovery and mobile-number change remain pending. The [revised roadmap](../docs/PROJECT_STATUS.md#revised-phase-7-roadmap) lists the full sequence.

Production student registration must remain disabled until production SMS delivery, shared CAPTCHA replay protection, controlled revised database rollout, the legacy registration compatibility decision and remaining rollout security checks are resolved. All previously recorded authentication, registration and production limitations remain open. Deferred frontend bundle optimization remains a separate task.

RTK Query replaces the earlier TanStack Query plan and owns server state and API caching. Redux Toolkit serves shared client state. [Project status](../docs/PROJECT_STATUS.md) · [Architecture](../docs/ARCHITECTURE.md)
