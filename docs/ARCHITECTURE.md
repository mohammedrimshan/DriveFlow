# DriveFlow architecture

## Implemented backend

DriveFlow is a driving-school ERP built as a modular monolith. One Node.js process hosts the Express 5 API and connects to MongoDB through Mongoose. The server connects to the database, registers dependencies, and starts listening. Express mounts Health, Authentication, and Master Data under the configurable API prefix, which defaults to `/api/v1`. Existing legacy self-registration routes and restricted Master Data access are mounted when student self-registration is explicitly enabled.

The backend uses strict TypeScript with NodeNext modules, Zod for validation, TSyringe for dependency injection, jsonwebtoken for JWTs, and bcrypt for password hashing. Morgan and Winston handle HTTP and application logging. pnpm manages dependencies using the backend package manifest and lockfile. TypeScript compiles the production entry point, and tsx runs development and maintenance scripts. [Package manifest](../backend/package.json)

## Folder structure and dependency direction

| Location | Responsibility |
| --- | --- |
| `backend/src/server.ts` and `app.ts` | Server lifecycle, Express middleware, and route composition |
| `backend/src/modules/<feature>/domain/` | Entities and repository or service interfaces |
| `backend/src/modules/<feature>/application/` | Use cases, DTOs, and response mappers |
| `backend/src/modules/<feature>/infrastructure/` | Mongoose models, repository implementations, persistence mappers, and provider adapters |
| `backend/src/modules/<feature>/presentation/` | Express routers, controllers, and request schemas |
| `backend/src/di/` | TSyringe container, tokens, and module registrations |
| `backend/src/config/`, `middleware/`, and `shared/` | Runtime configuration, cross-cutting HTTP behavior, enums, errors, and responses |
| `backend/src/infrastructure/` | Shared database, logging, and provider infrastructure |
| `backend/tests/`, `scripts/`, and `datasets/lgd/` | Test suites, maintenance scripts, and LGD dataset preparation |

Authentication and Master Data follow the four Clean Architecture layers. Routes and controllers invoke application use cases, which depend on domain contracts. Infrastructure implements those contracts and maps Mongoose documents into domain entities. Shared infrastructure provides a base repository for common persistence operations. The composition root binds repository and service implementations to tokens and builds use cases through explicit constructor injection. Controllers and authentication middleware resolve dependencies at the HTTP boundary. Health uses a smaller route and controller that checks the shared connection. [Dependency registrations](../backend/src/di/register-dependencies.ts)

## Authentication, authorization, and sessions

- Authentication supports Staff and Student account registration, login, logout, token refresh, current-user lookup, and password changes. Super Admin provisioning uses a maintenance script.
- Login issues JWT access and refresh tokens tied to the user and persisted session. The controller sets HTTP-only cookies with SameSite=Lax and the Secure flag in production. The access cookie is scoped to the API prefix and the refresh cookie to its authentication routes.
- Protected requests verify the access JWT and check session ownership, expiry, and revocation. The middleware also loads the current user, rejects blocked accounts, and attaches the current role and verification state to the request. Routes can require a role or verification state. Master Data administration requires a verified Super Admin.
- A session stores the user ID, a SHA-256 hash of the refresh token, expiration, and revocation state. Refresh verifies the JWT and session, checks the submitted hash, and issues a new access and refresh pair. An atomic conditional update replaces the hash and expiration only if the previous hash still matches and the session is active. Concurrent refreshes using the same token can rotate it only once.
- Logout revokes the relevant session using a verified, unexpired refresh JWT and the stable session ID. Refresh still requires the current token hash. Password changes revoke all sessions for the user. Origin-based CSRF middleware checks unsafe API requests against the configured allowlist. The API also applies general and login-specific rate limiting.

[Auth routes](../backend/src/modules/auth/presentation/routes/auth.routes.ts) · [Refresh use case](../backend/src/modules/auth/application/use-cases/refresh-token.use-case.ts) · [Session repository](../backend/src/modules/auth/infrastructure/repositories/session.repository.ts)

## Validation, errors, and configuration

Routes supply Zod schemas for request bodies, parameters, and queries to shared validation middleware. Typed application errors flow through the global error middleware, and shared response helpers produce consistent success and error envelopes. Shared enums define error codes, error messages, success messages, HTTP status codes, and domain values. Configuration for environment variables, cookies, JWTs, CORS, CSRF, and rate limits lives under `backend/src/config/`. Module-specific provider constants live with their adapters.

## MongoDB and geographical data

The backend connects through the configured MongoDB URI. The project requires a replica set for transaction-based operations. The location seeder uses a Mongoose session and transaction to write the hierarchy. Replica set membership and production topology were outside this source review. The database health endpoint reports connection state and returns HTTP 503 when MongoDB is disconnected. [Database configuration](../backend/src/infrastructure/database/mongodb/database-config.ts) · [Location seeder](../backend/src/infrastructure/database/seeders/location.seeder.ts)

Master Data serves authenticated reference data. Gender, blood group, relationship type, and residence type are static options. Educational qualifications and vehicle classes are persisted options that verified Super Admins can list, create, edit, activate, or deactivate.

The `locations` collection stores the hierarchy from country to state, district, and sub-district, with villages and towns under sub-districts. Country data is imported from FIRST.org, and the documented subnational coverage is Kerala, based on Local Government Directory (LGD) datasets. Child-location queries use internal MongoDB parent IDs. LGD tooling prepares and validates data for seeding, with API fetching available separately. [Master Data routes](../backend/src/modules/master-data/presentation/routes/master-data.routes.ts) · [LGD dataset guide](../backend/datasets/lgd/README.md)

India-wide PIN code lookup calls an external postal API. The adapter applies a timeout, validates and normalizes responses, and can return multiple post offices per PIN. Its process-local cache keeps up to 1,000 entries for 24 hours with least-recently-used eviction. Concurrent lookups for the same PIN share an in-flight request. Postal results and the LGD hierarchy are separate data sources, with no automatic mapping from postal results to LGD location IDs. [Postal service](../backend/src/modules/master-data/infrastructure/services/postal.service.ts)

## Testing architecture

Vitest runs in Node.js. Unit tests cover JWT and password services, test configuration, and smoke checks. Supertest exercises the Express app in API integration tests, and MongoDB integration tests use dedicated setup and cleanup hooks. Vitest runs files serially to avoid interference with the shared test database. V8 coverage is available. Dedicated automated Master Data tests are pending. [Vitest configuration](../backend/vitest.config.ts) · [Integration setup](../backend/tests/setup/integration-setup.ts)

## Phase 7.3A — Revised SMS OTP infrastructure

The OTP domain, application and infrastructure layers are complete and approved. The revised internal contract supports `STUDENT_REGISTRATION`, `FORGOT_PASSWORD` and `CHANGE_PHONE_NUMBER`, with server-derived registration draft, password recovery session and profile change request subjects respectively. Historical purposes, unversioned records and legacy cryptographic formats retain their existing semantics. The existing dual-contact registration HTTP routes remain feature-flagged. Revised mobile-only registration, recovery and phone-change HTTP integration is pending.

Revised challenges use policy version 2 and binding version 3. A dedicated HMAC-SHA-256 key protects six-digit codes, including leading zeros. Domain-separated digests bind the purpose, normalized destination, subject, parent session, applicable account and security version, parent-operation revision and authorization expiry. Code hashes also bind challenge identity and generation. Request correlation digests and random dispatch ownership digests use separate cryptographic domains. Generation increases monotonically, and the challenge revision is independent of the parent-operation revision. Digest comparisons use the existing constant-time utility. The application handles plaintext codes transiently during generation, dispatch and verification. The dedicated test provider and controlled development display are described below.

The application layer coordinates four caller-owned transactions. The authoritative parent resolver contract must validate and fence the parent operation within the same transaction. Concrete registration, recovery and phone-change callers remain future work.

| Boundary | Responsibility |
| --- | --- |
| A — Reservation | Revalidate parent authorization, atomically reserve persistent rate budgets and a pending candidate, retain request correlation and assign exclusive dispatch ownership. |
| Provider dispatch | Dispatch only after confirmed reservation commit, outside retriable transaction callbacks. Bound delivery time to the pending and parent deadlines. Classify provider outcomes as accepted, failed or uncertain. |
| B — Finalization | Revalidate authorization and current challenge state. Promote only the matching eligible candidate. Failed or uncertain replacement preserves the previous eligible code and its original expiry. |
| C — Verification | Require the live generation, atomically record incorrect attempts and aggregate limits, and cancel pending delivery on success or locking. |
| D — Proof consumption | Consume the bound, unexpired single-use proof in the same transaction as the authorized business operation. Failed business writes roll back consumption. |

Duplicate request correlations cannot dispatch again or reserve the same budget twice. Pending candidates are ineligible for verification, and revoked, consumed or incompatible terminal states prevent late promotion. Bounded history retains correlations through authorization expiry. An ambiguous reservation commit prevents dispatch, and an ambiguous finalization cannot return an unconfirmed usable reference. External acceptance and interruption can remain uncertain. Exactly-once handset delivery is outside this guarantee.

The revised persistence and rate-limit policy are detailed in the [database design](modules/students/DATABASE_DESIGN.md#phase-73a-revised-otp-persistence). The existing deployed database and historical migration remain separate from the revised schema definitions and isolated integration verification.

### OTP providers and runtime configuration

OTP registration is independent of student self-registration when explicitly configured. TSyringe retains the existing tokens and container-local instances. Equivalent registrations reuse the OTP graph, conflicting or incomplete registrations fail, and disabled child containers cannot inherit an active graph. Valid disabled configuration allows unrelated Auth, Master Data and Health services to operate. Enabled OTP requires validated SMS, email and key configuration and a transaction manager. Registration enabled with SMS disabled fails closed.

| Runtime | `SMS_PROVIDER` | `SMS_DEV_SHOW_OTP` | Behavior |
| --- | --- | --- | --- |
| Development | `disabled` | `false` | OTP graph disabled |
| Development | `mock` | `false` | Silent simulated acceptance |
| Development | `mock` | `true` | Explicit local terminal output |
| Test | `disabled` | `false` | OTP graph disabled |
| Test | `fake` | `false` | Controlled test-only provider |
| Production | `disabled` | `false` | SMS unavailable |

The configuration accepts strict boolean strings and rejects unsupported combinations, including production simulation providers. Enabled OTP requires a dedicated `OTP_HASH_SECRET` containing 64 hexadecimal characters and distinct from the JWT secrets. Configure `EMAIL_OTP_PROVIDER` as `mock` in development, `fake` in tests, or `smtp` in development or production with validated SMTP settings. Production SMS has no available delivery adapter until Phase 7.3B implements 2Factor.

Development plaintext display requires `NODE_ENV=development`, `SMS_PROVIDER=mock` and `SMS_DEV_SHOW_OTP=true`, plus explicit instance opt-in. The dedicated terminal adapter masks the phone number and isolates write errors without modifying shared stdout listeners. Overlapping pending writes return uncertainty without queuing plaintext. Mock acceptance describes simulated provider acceptance. Fake messages are bounded in test-only memory. Ordinary application logs and public responses exclude OTP codes and internal digests.

The Phase 7.3A.6 audit corrections enforce mandatory active, owned transactions at the rate-limit boundary (A6-01), validate newly persisted legacy digests while preserving historical reads (A6-02), and isolate development terminal output error handling (A6-03). Automated coverage and normal Windows terminal smoke testing verified the corrections. Actual broken stdout was not reproduced during the smoke test. The Phase 7.5 historical migration preflight implements the A6-04 safeguard. Developer automated verification passed in Phase 7.5. Controlled migration remains a prerequisite. [Verification and outstanding work](PROJECT_STATUS.md#phase-73a-otp-infrastructure-completion)

### Phase 7.3B 2Factor provider clarification

According to the developer-supplied confirmation from 2Factor support, the provider supports application-generated six-digit OTPs, including leading zeroes, and Indian mobile numbers with or without the `91` prefix. Provider request idempotency and automatic retries are unsupported. The exact API contract and availability of header-authenticated custom OTP delivery remain unconfirmed. The existing application-owned OTP and uncertain-delivery safeguards remain required. Commercial and DLT prerequisites are still under clarification. Production integration remains deferred, development continues using Mock SMS, and no payment, recharge or live SMS operation is authorized. [Provider clarification and outstanding decisions](PROJECT_STATUS.md#phase-73b-2factor-provider-clarification)

## Implemented frontend

The frontend uses React, strict TypeScript, Vite, pnpm, Tailwind CSS v4, and shadcn/ui with Radix. It follows a feature-based structure, with kebab-case filenames and PascalCase component names. The app layer composes routes, feature folders own page behavior, and shared folders contain reusable components, animations, and constants. [Frontend setup and layout](../frontend/README.md)

The VAHAN landing and sign-in pages were migrated from the Claude reference. The fixed VAHAN theme is a permanent design decision for public, student, staff, and admin interfaces. The existing scoped VAHAN token wrapper now serves public pages, protected layouts and the mobile dashboard drawer. The design uses a single palette across interfaces, with theme switching and persistence out of scope. React lazy loading splits the routes, and Motion uses `LazyMotion` and respects reduced-motion preferences. The landing and sign-in Lottie lanes load their player when visible and use a static poster for reduced motion. The animation was authored for DriveFlow because the reference asset's licence could not be verified. The runtime logo uses lossless WebP with verified decoded pixel equivalence and retains the original PNG in source.

The independently verified optimization baseline was **378.60 kB** for entry JavaScript and **127.21 kB** gzipped, down from **738.96 kB** and **234.12 kB** respectively. Production latency remains unmeasured.

### Phase 4.1 — Public media delivery

The completed Cloudinary foundation uses a public cloud name, versioned image IDs, and a shared URL builder and responsive image component. Source dimensions cap the responsive width candidates. Cloudinary negotiates the format and optimizes quality. The VAHAN BMW hero loads eagerly with high fetch priority and a dark fallback for missing configuration or delivery failure. Logos and the sign-in animation remain local. Uploads and private media are outside this foundation. [Cloudinary image component](../frontend/src/shared/components/media/cloudinary-image.tsx)

### Phase 4.2 — Shared client state

The Redux foundation is implemented with `@reduxjs/toolkit@2.16.0` and `react-redux@9.3.1`. `AppProvider` composes the Redux provider under React StrictMode. The store registers both RTK Query reducers and middleware, retains default middleware, and enables Redux DevTools in development. Typed hooks expose dispatch, selection, and store access. Redux Toolkit is reserved for genuine shared client state. React Hook Form owns form state and React components own local interactions. Independent Redux foundation verification passed. [Store](../frontend/src/app/store/store.ts) · [Typed hooks](../frontend/src/app/store/hooks.ts)

## Frontend authentication and routing architecture

### Phase 4.5A HTTP session boundary

The Auth interceptor now captures session ownership before dispatch for protected reads and mutations, including requests with refresh disabled. Successful responses and backend errors from an obsolete or expired session are rejected with a normalized session-changed error. A replay retains the original ownership. Known public routes and login, logout, and refresh have separate contracts. Automatic replay is limited to explicitly opted-in protected reads. The stale-success regression and transition coverage are included in the offline HTTP suite. Phase 4.5A and independent verification in Phase 4.5B are approved (27 HTTP tests passed).

Login, logout, and account replacement use the serialized session transition function. It blocks protected requests and drains refresh before cookie writes. Phase 5.3 extends this coordination across tabs. Browsers can still process cookie headers independently of application response ownership.

### Phase 4.5C RTK Query foundation

`baseApi` and `registrationApi` use independent reducer paths, middleware, tags, guarded Axios clients, and cache generations. Features use `injectEndpoints`, including the implemented current-user endpoint, and explicitly opt protected reads into refresh. The shared base query validates success envelopes and returns serializable status, message and data, using null for absent data and message on HTTP 204. Feature code validates payload-specific schemas. Normal caches retain unused entries for 60 seconds and registration caches for zero seconds. Refetch on focus and reconnect, polling, persistence and automatic network retries are disabled by default. Future list tags should use stable list IDs and entity tags should use canonical IDs to target mutation invalidations.

The store observes confirmed account expiration and authentication transitions. It blocks the affected cache, advances the generation, aborts pending work and resets only that slice. Future authentication calls use `runAccountCacheTransition` to drain refresh and reopen only after a successful authenticated transition. Logout leaves account queries blocked. `runRegistrationCacheTransition` independently serializes draft changes and reopens the cache only for an active draft. Reset and generation checks protect late successes and failures. Future protected layouts must unmount or skip queries during changes and render current-generation data, including using `currentData` for argument changes.

Credential-bearing operations must use ephemeral guarded Axios services outside RTK Query, including passwords, OTPs and CAPTCHA tokens. They must never be passed as Redux action arguments or persisted. After completion, invalidate or retrieve safe server-owned data. Limit student data in cache to fields needed by the active workflow and clear it on session change. Development DevTools may inspect Redux actions and cached personal data, so use synthetic data during development. Production DevTools remain disabled. Phase 4.5C is independently verified.

### Phase 4.6 bundle optimization

The Redux provider, both API reducers and middleware, and the shared authentication session coordinator initialize synchronously. The Axios clients load on demand at the base-query transport boundary. Refresh has a lazily loaded client with the same guarded configuration. Cache generation and cancellation are checked before and after client loading, and obsolete requests are discarded before transport. Error normalization is loaded when needed. The landing and login routes retain their existing lazy boundaries and Lottie remains viewport-triggered.

The production entry decreased from 535.37 kB to 470.38 kB in the implementation comparison. Local cold-load browser measurements with gzip enabled showed approximately 23 kB less transferred JavaScript per public route at 390 px and 1440 px. The initial request count stayed the same. RTK Query itself remains eagerly initialized to preserve store and session lifecycle behavior.

### Phase 5.1 authentication integration

The sign-in form validates email or Indian mobile identifiers and preserves the original password. The ephemeral login service sends exactly one normalized identifier to `POST /auth/login` through the guarded Axios client inside the serialized account cache transition. It checks the attempt generation before and after the cookie-writing request. On success, the current-user API injects `GET /auth/me` into `baseApi` using the CurrentUser tag. Its runtime schema validates the backend DTO, requires an ACTIVE account, and compares the returned ID to the login response ID before caching identity. INCOMPLETE student verification remains eligible for sign-in. The login screen confirms authenticated identity from RTK Query without showing personal details.

Failed login and failed identity retrieval leave account data cleared and block account cache access. A successful cookie-writing login followed by failed identity retrieval requires another sign-in. Clearing frontend cache alone does not clear HttpOnly cookies. Passwords remain outside Redux. Phase 5.1 independent verification confirmed staff and student login, invalid-password feedback, HttpOnly SameSite=Lax cookies and authenticated current-user access after reload. The temporary sign-in confirmation used in Phase 5.1 was replaced by role-based navigation in Phase 6.5. Super Admin login was subsequently verified in Phase 6.6. Live verified-mobile login remains deferred to Phase 7.

### Phase 5.2 authentication session lifecycle

Application initialization starts the current-user query once per runtime, including React StrictMode remounts. A lifecycle controller exposes initializing, authenticated, unauthenticated and recoverable-failure states without duplicating the account DTO held by RTK Query. It retains an active current-user subscription after restoration or login, releases obsolete subscriptions on transitions or confirmed expiration, and allows explicit retries after temporary failures. An anonymous initialization attempts one eligible refresh before showing the login form.

Sign-out uses the guarded `POST /auth/logout` client within `runAccountCacheTransition`. Account data is invalidated immediately, outstanding refresh and prior cookie-writing operations drain, and confirmation is shown only after a successful backend logout response. Failed logout remains blocked with a retry option. The registration cache is independent.

In controlled browser experiments with synthetic HttpOnly cookies, two concurrent protected requests shared a delayed refresh. Logout waited for the response, received the rotated cookie and cleared both cookies. A separate account replacement waited for refresh and preserved the replacement cookies while discarding old responses. JavaScript generation checks govern application state; browsers process Set-Cookie independently. Subsequent Phase 5.2 live verification demonstrated restoration, logout, automatic refresh, obsolete-token rejection and single-flight refresh across five concurrent requests.

### Phase 5.2A.3 session-scoped backend revocation

Previously, a lost refresh response could leave the browser holding an obsolete refresh JWT while logout matched only the latest stored hash. The approved correction verifies the refresh JWT, checks the session owner, active session and current account security version, then conditionally sets the original session's revocation timestamp using its stable ID, owner and expected security version. The internal repository outcome distinguishes a revoked session from an inactive or unmatched session. Refresh rotation retains the current-hash compare-and-set.

If rotation precedes logout, the same stable session is revoked. If logout precedes rotation, the rotation's active-session predicate fails. Logout remains idempotent and propagates database write failures before the controller clears cookies or returns success. Unversioned legacy sessions retain current-hash-only cleanup and remain ineligible for authentication. Existing indexes, JWT validation, CSRF, registration isolation and account-wide password invalidation are preserved. No schema migration is required.

An expired obsolete JWT cannot authorize revocation. Possession of a stolen, unexpired obsolete refresh JWT permits revocation of its original session and grants no authentication credentials. Phases 5.2 and 5.2A are independently verified and approved. The approved baseline includes 168 backend automated tests, 59 frontend automated tests, 14 live backend security assertions and seven final frontend regression assertions.

### Phase 5.3.2 cross-tab authentication coordination

Normal authentication uses the browser's Web Locks API, BroadcastChannel and non-sensitive shared coordination metadata under `driveflow:auth:v1`. A versioned notification contains only a change type and sequence. Tabs validate incoming messages and independently read the current metadata. The storage record contains a browser-generated account epoch, refresh revision, sequence, operation and pending/settled/uncertain phase. It contains no credentials, backend session identifiers, user identifiers, roles or personal information. These values coordinate browser operations and cannot establish authenticated identity.

The existing local transition queue drains the local refresh before obtaining an exclusive cross-tab lock. Login, logout and refresh use that exclusive lock and guarded credentialed Axios transport. Protected HTTP transport holds a shared lock until its adapter settles, checking its account epoch and actual dispatch revision. The shared lock is released before the interceptor obtains an exclusive refresh lock. Login releases the exclusive lock before current-user confirmation. Queued work checks ownership again, and a newer shared refresh revision suppresses another rotation for the same failed credential. Lock acquisition is bounded to 30 seconds and queued protected requests can be cancelled. Refresh waiters continue to use the existing local single-flight coordination.

An external account epoch change invalidates only the account cache and local session generation. The lifecycle releases obsolete subscriptions, aborts queries and confirms identity through `GET /auth/me` before publishing authenticated state. Ordinary refresh completion advances the revision without clearing account data. Pending or uncertain logout blocks automatic restoration and requires explicit retry. An interrupted login or refresh can require explicit sign-in. A tab rechecks coordination metadata on focus, visibility and page restoration. Storage events provide notification fallback when BroadcastChannel is unavailable. No browser credentials are persisted or broadcast.

Authentication fails safely when Web Locks, a secure context or reliable shared storage is unavailable. Use one canonical frontend origin per authentication cookie scope. Browser coordination cannot cover independent origins, profiles, storage partitions or clients that do not participate. Browser closure, network interruption and request timeouts can release a lock with a backend operation's outcome still uncertain. Already-dispatched responses may still affect cookies, so the pending and uncertain markers block automatic mutation retries, and the backend's existing rotation and session-scoped revocation remain necessary. Future password changes and any other normal cookie-writing operations must use the same exclusive coordination boundary.

Restricted registration clients, cache generation and draft cookies remain independent. Current student activation returns `activated: true` and `loginRequired: true` without establishing normal authentication cookies. The fixed VAHAN design and reduced-motion support are preserved.

Phase 5.3.2 implementation verification passed all 73 frontend tests, including the existing 59 and 14 new deterministic cross-tab tests. TypeScript, ESLint, production build, frozen lockfile installation, supply-chain policy checks and dependency audit passed. The entry bundle measured 477.99 kB (159.79 kB gzipped), compared with 471.60 kB (157.78 kB gzipped) in Phase 5.2.

### Phase 5.3.5 final authentication verification

Normal authentication implementation, including session revocation and cross-tab coordination, is complete within the current scope. Phase 5.3.5 independently supplied results confirmed 168/168 backend automated tests, 73/73 frontend automated tests, 14/14 live backend security assertions and 7/7 frontend session lifecycle regression checks. Live cross-tab verification passed login and logout synchronization, concurrent refresh deduplication, account identity switching, inactive-tab identity restoration, new-tab authentication restoration and independent browser-profile isolation.

Remaining verification and limitations:

- Interrupted-refresh recovery has automated coverage and remains unconfirmed in live testing.
- Full Redux account cache eviction and recovery from genuine browser tab suspension remain unverified independently in a live browser. Inactive-tab identity restoration was verified.
- Live restricted registration-session isolation is deferred to Phase 7.
- Revocation using expired obsolete refresh JWTs remains deferred. Current logout requires a cryptographically verified, unexpired refresh JWT for session-scoped revocation.
- Reliable cross-tab coordination requires supported browser APIs, a secure context, reliable shared storage and a canonical frontend origin for the authentication cookie scope.

### Phase 6 protected routes and role layouts

Phases 6.1 through 6.7 are complete, approved and merged into `develop` through PR #6. Route identifiers and paths are centralized in `shared/constants/routes.ts`, with an exhaustive role-to-dashboard map and reusable public, guest-only and role authorization policies in `shared/config/route-authorization.ts`. Account roles and statuses are shared between authorization and the Auth response schema. [Route policies](../frontend/src/shared/config/route-authorization.ts) · [Application routing](../frontend/src/app/router/app-routes.tsx)

| Route | Access |
| --- | --- |
| `/` and `/students/register` | Public. Registration remains an independent placeholder. |
| `/login` and `/forgot-password` | Guest-only. Password recovery remains a placeholder. |
| `/student` and `/student/dashboard` | Active Student accounts across all five verification statuses. |
| `/staff` and `/staff/dashboard` | Active Staff accounts. |
| `/admin` and `/admin/dashboard` | Active Super Admin accounts. |
| `/unauthorized` and unmatched routes | Access-denied and not-found presentation, with appropriate return navigation. |

`AuthGuard` evaluates the existing authentication lifecycle and `useAuthenticatedUser`, which selects the validated RTK Query identity without initiating requests. Protected content is withheld during initialization, transitions, recoverable failures and inconsistent identity. `GuestOnlyGuard` preserves the login outlet while authentication is pending and redirects only after confirmed identity. `RoleGuard` enforces the assigned role at each nested route group. Feature-specific verification restrictions remain separate. Frontend route authorization is a UI boundary. Backend authentication, role, account status, verification and resource ownership checks remain authoritative for every API operation.

Intended-route restoration uses a registered destination identifier in React Router navigation state. The resolver checks the authorized role and allowlisted destination, falling back to the role dashboard for invalid input. Guest redirects use replace navigation and clear consumed state. Confirmed logout advances the lifecycle to anonymous and the protected guard redirects to login without obsolete intended state. Uncertain logout stays in recovery with explicit retry. Browser history re-entry is evaluated against current authorization. Authentication services and HTTP interceptors remain independent of router navigation.

The Student, Staff and Super Admin layouts use one reusable dashboard shell with an Outlet, role-specific navigation, authenticated account details and the existing sign-out service. The role parent indexes redirect to their corresponding dashboards. Authenticated outlets and the dashboard frame are keyed by the confirmed account generation. Account replacement and cross-tab invalidation remove obsolete content and local layout state, while ordinary refresh preserves the authenticated generation. Only actual cached account information is displayed. Sidebar navigation adapts to desktop and mobile, with a Radix modal drawer, keyboard focus management, skip link and the existing reduced-motion support. Guards, layouts and dashboard pages are lazy loaded. [Dashboard shell](../frontend/src/app/layouts/dashboard-shell.tsx) · [Authenticated identity hook](../frontend/src/features/auth/hooks/use-authenticated-user.ts)

### Phase 6.7 verification and performance review

The developer confirmed 120/120 frontend automated tests, passing TypeScript, ESLint and production build, and all 14 live browser scenarios. Phase 6.7 separately reran the 120 frontend tests, typecheck, lint and build successfully. Codex did not independently execute the live scenarios. The complete live scenario list and verification limitations are recorded in [PROJECT_STATUS.md](PROJECT_STATUS.md#phase-67-final-frontend-routing-verification). Phase 5.3 deferred verification and registration limitations still apply.

The production build reproduced the independently verified entry size of 483.62 kB (161.40 kB gzipped). The preferred entry target is 450 kB, and the 500 kB chunk warning threshold is a build diagnostic. Real-world performance remains unmeasured. The entry has no additional static JavaScript chunk imports. React/React DOM, React Router, both RTK Query slices and their middleware, the shared session coordinator, Motion's eager `domAnimation` features and the shared Button/class-merging utility are in its static dependency graph. Lazy guards, layouts, dashboard shell, login form, Axios transport and Lottie player split into separate chunks. Application initialization still loads the authentication lifecycle and normal transport to restore identity, and the public account links also consume the lifecycle.

An in-memory bundle review with dotenv loading disabled and no output files written attributed approximately 83.8 kB of minified entry bytes to Motion-related packages and 26.0 kB to `cn`. React DOM accounted for approximately 206.5 kB, Redux Toolkit 61.5 kB and React Router 38.3 kB. These source-map allocations estimate code contribution and do not predict removable bytes or compressed savings. A separate optimization phase is justified to evaluate public-route-scoped Motion features, class-merging and eager UI import boundaries, and the RTK Query React adapter's cost while retaining both API slices. Measure route-specific cold loading and responsiveness before and after changes. The full recommended review and its risks are in [frontend/README.md](../frontend/README.md#phase-67-bundle-review). No optimization changes were made during Phase 6.7.

### Post-merge baseline and pending frontend work

Git Milestone 4 merged through PR #6 at commit `2e913a252b40d333ab6a246d9f88095ee9195ec4`. Developer-confirmed post-merge verification was completed on December 19, 2026. Results were 126/126 backend unit tests, 42/42 backend integration tests and 120/120 frontend regression tests, totaling 288/288. All backend TypeScript checks and production build and frontend TypeScript, ESLint and production build passed. The development server ran on port 5000 after resolving a `NODE_ENV` startup issue through PowerShell configuration without source changes. The developer confirmed `GET /api/v1/health` returned HTTP 200 with `success=true`, `server=UP`, and `database=CONNECTED`. Git verification recorded a clean working tree, passing whitespace check and synchronized `develop` with 0 commits ahead or behind its remote. These results describe the baseline before the documentation update. See the [post-merge verification record](PROJECT_STATUS.md#git-milestone-4--post-merge-verification) for details.

The latest developer-confirmed entry bundle is 731.15 kB (235.73 kB gzipped), compared with the previous 483.62 kB (161.42 kB gzipped) baseline. The increase remains unexplained and requires investigation before release. The preferred entry target remains 450 kB and the configured warning threshold remains 500 kB. Phase 7.3A and Phase 7.4 are complete and approved. Phase 7.3B production SMS delivery remains deferred. The revised student registration backend is implemented and developer-verified in Phase 7.5. The frontend remains pending. Production registration must remain disabled until production SMS delivery, shared CAPTCHA replay protection, the legacy registration compatibility decision and remaining rollout security checks are resolved. Existing authentication, registration and production deployment limitations still apply. [Current roadmap](PROJECT_STATUS.md#revised-phase-7-roadmap)

Future business modules and production deployment are tracked in [project status](PROJECT_STATUS.md). Their deployment topology remains to be defined.

## Phase 7.4 Course package backend

The Courses module uses Clean Architecture. Domain policies and repository interfaces govern canonical identifiers, integer paise amounts and optimistic business versions. Application use cases coordinate the Course repository and the narrow Master Data vehicle-class reference repository through the existing transaction manager. Infrastructure uses Mongoose, and Express presentation validates requests, authorizes normal Auth sessions and maps explicit response DTOs. Courses has no Student persistence dependency. The shared Master Data repository instance is exposed under both repository contracts through DI.

### Business policies

- Only verified, active Super Admin accounts can manage packages. Codes are globally unique across active and inactive packages, uppercase, immutable, 1–50 characters and limited to letters A–Z, digits, underscores and hyphens. Identical configurations with different codes are allowed.
- Names are required and limited to 150 characters. Descriptions are optional, nullable and limited to 500 characters. A package has 1–20 distinct vehicle class ObjectIds and explicit theory inclusion.
- Amounts are integer paise in INR, from 100 through 10,000,000 inclusive. There are no zero-price packages, discounts, negotiated prices or student-specific overrides.
- Creation is inactive with version 1 and submission fence 0. Updates and lifecycle transitions require an expected version. Nonempty same-value updates increment version. Repeated activation or deactivation returns a conflict. Deletion is prohibited. Creator and modifier identities come from authenticated context.
- All required vehicle classes must be active for creation, reference replacement and activation. Inactive references make packages effectively unavailable; reactivation restores eligibility only when the package and all references are active. Listing remains informational. Historical snapshots must preserve the price and metadata captured at submission.
- Administrative page and limit default to 1 and 10, with maximum limit 100 and offset 10,000. Search is trimmed and limited to 150 characters. Filtering precedes pagination; ordering is by name and ID.

### Administrative API

All routes use the existing `/api/v1` prefix (configurable), cookie authentication, normal session ownership and security-version validation, role and verification middleware, active-account checks, origin-based CSRF protection for mutations, general rate limits and strict Zod validation. Administrative responses use `Cache-Control: no-store`. Errors and success bodies use existing API envelopes. The router exposes only the following operations.

| Method | Route suffix | Status | Request |
| --- | --- | --- | --- |
| POST | `/courses/admin/packages` | 201 | Code, name, optional nullable description, vehicleClassIds, includesTheory, amountMinor |
| GET | `/courses/admin/packages` | 200 | Optional page, limit, isActive (`true` or `false`), search |
| GET | `/courses/admin/packages/:id` | 200 | ObjectId |
| PATCH | `/courses/admin/packages/:id` | 200 | expectedVersion and at least one editable field |
| POST | `/courses/admin/packages/:id/activate` | 200 | expectedVersion |
| POST | `/courses/admin/packages/:id/deactivate` | 200 | expectedVersion |

Illustrative creation request (the reference ID must come from active Master Data):

```json
{
  "code": "EXAMPLE_LMV",
  "name": "Example course",
  "description": null,
  "vehicleClassIds": ["111111111111111111111111"],
  "includesTheory": true,
  "amountMinor": 1200000
}
```

Illustrative creation response (synthetic identifiers and timestamps):

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Course created successfully",
  "data": {
    "id": "222222222222222222222222",
    "code": "EXAMPLE_LMV",
    "name": "Example course",
    "description": null,
    "vehicleClassIds": ["111111111111111111111111"],
    "includesTheory": true,
    "amountMinor": 1200000,
    "currency": "INR",
    "version": 1,
    "isActive": false,
    "createdByUserId": "333333333333333333333333",
    "updatedByUserId": "333333333333333333333333",
    "createdAt": "2026-01-01T00:00:00.000Z",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  }
}
```

For example, `{"expectedVersion":1,"amountMinor":1300000}` updates the price. A lifecycle request uses `{"expectedVersion":2}`. List data contains `items`, `page`, `limit`, `total` and `totalPages`. Internal fences never appear in the administrative DTO. Missing packages return `COURSE_PACKAGE_NOT_FOUND` (404); stale versions and repeated state transitions return `COURSE_PACKAGE_VERSION_CONFLICT` (409); unavailable references return `COURSE_PACKAGE_UNAVAILABLE` (409). Duplicate canonical codes return `DUPLICATE_RESOURCE` (409). Unexpected failures use sanitized error responses.

### Price privacy and authoritative snapshots

The internal selectable use case obtains active vehicle-class IDs from Master Data and queries a price-free database projection. Its explicit mapper permits only ID, code, name, description, vehicleClassIds, includesTheory and version. Pricing, currency, payment details, historical snapshots, internal counters and audit fields are excluded. Course names and descriptions intended for students must contain no pricing information. A content-policy or separate display-field decision remains required before mounting student-facing routes; semantic price privacy cannot be assured by regular expressions. `GET /courses/selectable` and DELETE are absent.

The snapshot application service receives the original selected Course ID and version and the caller-owned transaction context. It conditionally increments the Course submission fence, fences active authoritative Master Data references in sorted ID order and constructs a snapshot with authoritative pricing, version, code, name, ordered vehicle metadata, theory inclusion and server timestamp. Both fences preserve administrative timestamps. Callers must keep the selected version fixed across transaction retries, propagate failures out of callbacks and persist the Student record in the same transaction as implemented in Phase 7.5. Snapshot dates are defensively copied and the revised Student profile persists the immutable snapshot. No independent transaction or Student write is performed by this service.

### Feature flag and persistence deployment

`COURSE_PACKAGES_ENABLED` accepts only `true` or `false` and defaults to `false`. Disabled startup does not expose Course routes or require Course persistence. Course model `autoCreate` and `autoIndex` remain false. Enabled server startup checks the collection, exact required indexes and supported writable MongoDB replica set before accepting HTTP requests. Startup does not provision or repair indexes.

Collection `course_packages` stores canonical code, name, description, vehicle class IDs, theory inclusion, integer amount, INR currency, business version, submission fence, active status and creator/modifier timestamps and IDs. Required indexes are:

| Name | Keys | Constraint |
| --- | --- | --- |
| `uq_course_packages_code` | `{code:1}` | Global unique |
| `idx_course_packages_name` | `{name:1,_id:1}` | Standard |
| `idx_course_packages_active_name` | `{isActive:1,name:1,_id:1}` | Standard |

The versioned `courses-v1` tool uses explicit database confirmation and replica-set validation, read-only dry-run and verify, and controlled idempotent apply. It checks canonical code compatibility, duplicate codes and conflicting index definitions before creating missing items. It preserves unrelated indexes and data, and does not seed packages. Supply the confirmed database URI through the process environment without printing it. From `backend`, the supported command forms are:

```powershell
pnpm exec tsx scripts/migrate-courses-v1.ts --mode dry-run --database <database> --confirm-database <database> --replica-set <replica-set>
pnpm exec tsx scripts/migrate-courses-v1.ts --mode apply --database <database> --confirm-database <database> --replica-set <replica-set> --maintenance-authorized yes --restore-verified yes --backup-file <backup-path> --backup-sha256 <sha256>
pnpm exec tsx scripts/migrate-courses-v1.ts --mode verify --database <database> --confirm-database <database> --replica-set <replica-set>
```

Replace placeholders with separately authorized values. Apply requires a verified nonempty backup with matching SHA-256, documented maintenance authorization and verified restoration. No migration has been executed during Phase 7.4 implementation. A6-04 was an outstanding Phase 7.4 prerequisite and is addressed by the Phase 7.5 mixed-version preflight safeguard. The Course migration does not execute or resolve the historical Students migration.

Phase 7.4 implementation and automated verification are complete and developer-approved. All 32 manual verification steps passed, including 560 backend unit tests, 251 backend integration tests and 120 frontend regression tests, totaling 931 passing tests. All four TypeScript checks, backend and frontend builds, frontend ESLint, complete whitespace inspection and preservation of the previous 20 file hashes passed. Course migration tooling has been tested. Actual application-database migration and deployment remain subject to separate authorization. The student-facing endpoint and immutable Student snapshot persistence are implemented and developer-verified in Phase 7.5. Production deployment, admission/payment confirmation and the Course management frontend remain pending. `COURSE_PACKAGES_ENABLED` must remain false until the collection and indexes have been provisioned and verified. Production readiness has not been approved.

## Phase 7.5 mobile-first Student registration

Implemented and approved after developer-controlled automated verification. The existing six Students and OTP collections remain the persistence boundary. Policy version 2 distinguishes revised drafts from historical records. Restricted credentials use hashed opaque values and the existing HttpOnly registration cookie. `MOBILE_VERIFICATION` permits OTP operations and `MOBILE_VERIFIED_REGISTRATION` permits personal details, addresses and Course selection. Both are bounded by the original session and draft expiry. Normal Auth cookies do not authorize revised registration and restricted credentials do not authorize account endpoints.

The authoritative OTP resolver fences the draft and session in each caller-owned OTP transaction. It binds the canonical `STUDENT_REGISTRATION` SMS operation to its normalized destination, draft, restricted session, phone revision and expiry. The existing revised OTP policy, rolling budgets, request correlation and delivery promotion rules apply. CAPTCHA is redeemed before dispatch and final submission, using separate action names and opaque context binding. External SMS, CAPTCHA and password hashing occur outside retryable transaction callbacks. Successful verification consumes its proof and rotates the restricted credential in one subsequent transaction. If that transaction or its response is interrupted, recovery can require restarting registration.

Changing the phone revokes prior sessions, invalidates incompatible OTP authorization, clears all saved form data and increments the phone revision without extending expiry or clearing persistent abuse budgets. Revised records cannot be mutated through the historical draft repository flow.

The Student Course choice query excludes inactive packages and packages with missing, inactive or unidentified vehicle-class references before pagination and total counting. It projects only ID, version, vehicle class IDs and theory inclusion. The approved controlled labels cover LMV, MCWG, MCWOG and TRANS. Selection checks the authoritative fenced reference codes, and final submission checks the codes captured from those references in the caller-owned snapshot transaction. Administrative availability and the immutable snapshot contract are preserved. Arbitrary Course and Master Data text and all price fields are excluded. Identical controlled choices can be indistinguishable; additional display semantics require approval.

Final submission rechecks and fences authorization, captures the selected Course version with the existing Course and reference fences, revalidates details, creates the verified mobile-only ACTIVE/PENDING Student and profile with a private immutable Course snapshot and PENDING payment, then clears draft PII and revokes restricted sessions in the same transaction. The origin-draft unique index and verified-phone unique index protect concurrent submissions. There is no normal session creation. Pending students may authenticate, and Master Data access is denied to pending accounts. Future Student business routes must enforce approved admission server-side. Phase 7.6 applies the approved-only Master Data boundary when the admission feature flag is enabled.

`students-v2` is a separately authorized migration supporting read-only dry-run and verify and backup/maintenance-gated apply. It verifies historical indexes and topology, creates the revised OTP binding and origin-draft indexes, then retires incompatible legacy self-registration state without modifying normal accounts or sessions. `students-v1` preflight rejects mixed-version records before writes (A6-04). The revised feature requires `STUDENT_MOBILE_REGISTRATION_ENABLED=true`, `COURSE_PACKAGES_ENABLED=true`, the legacy self-registration flag disabled, compatible indexes and an allowed SMS/CAPTCHA configuration. Production remains fail-closed pending the production provider and shared CAPTCHA replay protection. Actual migration and feature activation require separate authorization. No application-database migration or real SMS delivery was executed as part of Phase 7.5 verification. See [Student API contracts](modules/students/API_CONTRACTS.md#phase-75-mobile-first-api) and [database design](modules/students/DATABASE_DESIGN.md#phase-75-revised-registration-persistence).

The developer confirmed 24/24 verification steps and 972/972 regression tests passed (575 backend unit, 277 backend integration and 120 frontend). Focused Phase 7.5 unit and integration tests passed 14/14 and 26/26. Coverage verifies conditional Course eligibility, private price isolation, transaction rollback, credential rotation and protection against late replacement SMS acceptance after final submission. All four TypeScript checks, frontend ESLint, backend and frontend production builds, complete whitespace inspection, 49 working-tree hashes and the actual Git index passed verification. Phase 7.6 admission and payment backend implementation is in place, pending developer verification. Production readiness and frontend registration remain pending. See the [Git Milestone 7 verification record](PROJECT_STATUS.md#git-milestone-7--phase-75-verification).

## Phase 7.6 — Admission and payment architecture

Admissions owns review outcomes, immutable financial agreement, admission revision and financial total. Auth remains authoritative for verification and account status; Students owns the profile and historical snapshot. Payments owns original payment evidence, effective payment values, append-only corrections and receipt metadata. Notifications owns an outbox with deterministic event identity. Repository interfaces and one MongoDB transaction coordinate these boundaries. Auth actor and session fences prevent mutations after concurrent revocation or role/status changes.

New Course financial terms use version 1, integer INR minor units, configurable session allowances, installment milestones and additional charges. A fenced Course version and canonical references determine the immutable snapshot at submission. Financial properties remain excluded from registration choices. Revised Course eligibility validates candidate records before pagination; catalogue growth may require a separate query optimization. Old snapshots preserve their original fee; authorized completion records actor, time and reason, and unknown historical payment totals restrict further processing. Zero reconciliation is deferred pending an approved financial evidence policy. Historical approval metadata remains unknown when unavailable; the API identifies historical approval explicitly. Original payment confirmation metadata remains immutable, with correction actors and timestamps recorded separately.

Review and minimum-advance payment can arrive in either order. Approval, account verification, financial projection, audit and notification records commit atomically. Rejection preserves login and own information; Super Admin reopening clears successful review and requires a new review. Corrections preserve originals and evidence, never cancel approved admission, and can reinstate payment restrictions. Session-count eligibility is reusable policy; authoritative attendance and scheduling are deferred. Current summaries mark attendance progress unknown and use advance-only preliminary eligibility.

Receipts use private authenticated Cloudinary storage with a 5 MiB content-signature limit, a staged operation-bound metadata record and short-lived authorized retrieval. Provider calls run outside retryable transactions. Ambiguous uploads are retained for reconciliation; no destructive cleanup runs. The offline fake is restricted to test runtime. Receipt validation checks bounded JPEG segment and scan structure, PNG chunk lengths and CRCs, and PDF header, cross-reference pointer and EOF. Full decoding, malware scanning and live authenticated PDF delivery remain pending. Target and purpose authorization precede multipart processing, followed by transactional revalidation. Orphan cleanup requires durable upload-operation tracking or provider-side reconciliation and remains disabled.

The admission feature flag defaults to disabled. Startup requires Course and mobile persistence readiness and admissions-v1 verification; production remains closed pending mandatory document verification. The legacy registration feature is incompatible with the admission flag. No actual migration, provider operation or runtime verification was performed in Phase 7.6 implementation. See [database design](modules/students/DATABASE_DESIGN.md) and [API contracts](modules/students/API_CONTRACTS.md).
