# DriveFlow architecture

## Implemented backend

DriveFlow is a driving-school ERP built as a modular monolith. One Node.js process hosts the Express 5 API and connects to MongoDB through Mongoose. The server connects to the database, registers dependencies, and starts listening. Express mounts Health, Authentication, and Master Data under the configurable API prefix, which defaults to `/api/v1`.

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
- Logout revokes the relevant session, and password changes revoke all sessions for the user. Origin-based CSRF middleware checks unsafe API requests against the configured allowlist. The API also applies general and login-specific rate limiting.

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

## Implemented frontend

The frontend uses React, strict TypeScript, Vite, pnpm, Tailwind CSS v4, and shadcn/ui with Radix. It follows a feature-based structure, with kebab-case filenames and PascalCase component names. The app layer composes routes, feature folders own page behavior, and shared folders contain reusable components, animations, and constants. [Frontend setup and layout](../frontend/README.md)

The VAHAN landing and sign-in pages were migrated from the Claude reference. The fixed VAHAN theme is a permanent design decision for the public site and future student, staff, and admin interfaces. The current public styles are scoped to the public pages. The design uses a single palette across interfaces, with theme switching and persistence out of scope. React lazy loading splits the routes, and Motion uses `LazyMotion` and respects reduced-motion preferences. The sign-in Lottie lane loads when visible and uses a static poster for reduced motion. Its animation was authored for DriveFlow because the reference asset's licence could not be verified. The runtime logo uses lossless WebP with verified decoded pixel equivalence and retains the original PNG in source.

The independently verified optimization baseline was **378.60 kB** for entry JavaScript and **127.21 kB** gzipped, down from **738.96 kB** and **234.12 kB** respectively. Production latency remains unmeasured.

### Phase 4.1 — Public media delivery

The completed Cloudinary foundation uses a public cloud name, versioned image IDs, and a shared URL builder and responsive image component. Source dimensions cap the responsive width candidates. Cloudinary negotiates the format and optimizes quality. The VAHAN BMW hero loads eagerly with high fetch priority and a dark fallback for missing configuration or delivery failure. Logos and the sign-in animation remain local. Uploads and private media are outside this foundation. [Cloudinary image component](../frontend/src/shared/components/media/cloudinary-image.tsx)

### Phase 4.2 — Shared client state

The Redux foundation is implemented with `@reduxjs/toolkit@2.16.0` and `react-redux@9.3.1`. `AppProvider` composes the Redux provider under React StrictMode. The store registers both RTK Query reducers and middleware, retains default middleware, and enables Redux DevTools in development. Typed hooks expose dispatch, selection, and store access. Redux Toolkit is reserved for genuine shared client state. React Hook Form owns form state and React components own local interactions. Independent Redux foundation verification passed. [Store](../frontend/src/app/store/store.ts) · [Typed hooks](../frontend/src/app/store/hooks.ts)

## Planned frontend architecture

### Phase 4.5A HTTP session boundary

The Auth interceptor now captures session ownership before dispatch for protected reads and mutations, including requests with refresh disabled. Successful responses and backend errors from an obsolete or expired session are rejected with a normalized session-changed error. A replay retains the original ownership. Known public routes and login, logout, and refresh have separate contracts. Automatic replay is limited to explicitly opted-in protected reads. The stale-success regression and transition coverage are included in the offline HTTP suite. Phase 4.5A and independent verification in Phase 4.5B are approved (27 HTTP tests passed).

Future login, logout, and account replacement must use the serialized session transition function. It blocks protected requests and drains refresh before cookie writes. A browser can still process a stale response's cookie headers. Live cookie rotation, logout races, and cross-tab coordination remain scheduled for Phase 5.

### Phase 4.5C RTK Query foundation

`baseApi` and `registrationApi` use independent reducer paths, middleware, tags, guarded Axios clients, and cache generations. Production endpoint definitions start empty. Features use `injectEndpoints` and explicitly opt protected reads into refresh. The shared base query validates success envelopes and returns serializable status, message and data, using null for absent data and message on HTTP 204. Feature code validates payload-specific schemas. Normal caches retain unused entries for 60 seconds and registration caches for zero seconds. Refetch on focus and reconnect, polling, persistence and automatic network retries are disabled by default. Future list tags should use stable list IDs and entity tags should use canonical IDs to target mutation invalidations.

The store observes confirmed account expiration and authentication transitions. It blocks the affected cache, advances the generation, aborts pending work and resets only that slice. Future authentication calls use `runAccountCacheTransition` to drain refresh and reopen only after a successful authenticated transition. Logout leaves account queries blocked. `runRegistrationCacheTransition` independently serializes draft changes and reopens the cache only for an active draft. Reset and generation checks protect late successes and failures. Future protected layouts must unmount or skip queries during changes and render current-generation data, including using `currentData` for argument changes.

Credential-bearing operations must use ephemeral guarded Axios services outside RTK Query, including passwords, OTPs and CAPTCHA tokens. They must never be passed as Redux action arguments or persisted. After completion, invalidate or retrieve safe server-owned data. Limit student data in cache to fields needed by the active workflow and clear it on session change. Development DevTools may inspect Redux actions and cached personal data, so use synthetic data during development. Production DevTools remain disabled. Phase 4.5C is independently verified.

### Phase 4.6 bundle optimization

The Redux provider, both API reducers and middleware, and the shared authentication session coordinator initialize synchronously. The Axios clients load on demand at the base-query transport boundary. Refresh has a lazily loaded client with the same guarded configuration. Cache generation and cancellation are checked before and after client loading, and obsolete requests are discarded before transport. Error normalization is loaded when needed. The landing and login routes retain their existing lazy boundaries and Lottie remains viewport-triggered.

The production entry decreased from 535.37 kB to 470.38 kB in the implementation comparison. Local cold-load browser measurements with gzip enabled showed approximately 23 kB less transferred JavaScript per public route at 390 px and 1440 px. The initial request count stayed the same. RTK Query itself remains eagerly initialized to preserve store and session lifecycle behavior.

Frontend authentication, student registration, and password recovery still await integration. RTK Query replaces the earlier TanStack Query plan and owns server state and caching, including authenticated account data and registration drafts. The guarded Axios transport serves RTK Query through a custom base query.

1. Independently verify and approve Phase 4.6.
2. Record Frontend Git Milestone 2 after approval.
3. Prepare live authentication verification.
4. Integrate backend authentication.
5. Implement protected routes and role-based layouts.
6. Integrate student self-registration.

Future business modules and production deployment are tracked in [project status](PROJECT_STATUS.md). Their deployment topology remains to be defined.
