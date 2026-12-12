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

The VAHAN landing and sign-in pages were migrated from the Claude reference. The public pages use scoped theme tokens independent of future ERP dashboard themes. React lazy loading splits the routes, and Motion uses `LazyMotion`. The Lottie lane loads when visible and uses a static poster for reduced motion. Its animation was authored for DriveFlow because the reference asset's licence could not be verified. The runtime logo uses lossless WebP with verified decoded pixel equivalence and retains the original PNG in source.

The optimized entry bundle is **378.60 kB**, down from **738.96 kB**. The gzipped entry is **127.21 kB**, down from **234.12 kB**. TypeScript, ESLint, the production build, frozen install, and audit passed in independent verification. The audit reported no known dependency vulnerabilities. Production latency remains unmeasured.

## Planned frontend architecture

Frontend authentication, student registration, and password recovery still await integration. Redux Toolkit will manage global client state and theme preferences. RTK Query replaces the earlier TanStack Query plan for server state and caching. The Axios transport and interceptor layer will also serve RTK Query through a custom Axios base query.

1. Redux Toolkit store and typed custom hooks.
2. Theme state management.
3. Axios clients and interceptors.
4. RTK Query with a custom Axios base query.
5. Backend authentication integration.
6. Protected routes and role-based layouts.
7. Student self-registration.

Future business modules and production deployment are tracked in [project status](PROJECT_STATUS.md). Their deployment topology remains to be defined.
