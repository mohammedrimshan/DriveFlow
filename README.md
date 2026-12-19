
# DriveFlow

A modern Driving School ERP and Management System designed to
streamline student registration, driving school operations,
enrollment, payments and licence application tracking.

## Features

### Implemented

- Role-based authentication for Super Admin, Staff and Student.
- JWT-based authentication using HTTP-only cookies.
- Access and refresh token management.
- Session management and password management.
- Account and verification status management.
- Static and dynamic master-data management.
- Country and geographical location management.
- Kerala geographical hierarchy.
- India-wide PIN code lookup.
- External service integration and response validation.
- Revised SMS OTP infrastructure (Phase 7.3A), including generation-specific protection, atomic rate limiting, proof consumption and development/test providers.

### Planned

- Revised mobile-only student registration, course packages and admission approval. Revised OTP HTTP orchestration remains pending.
- Student document management.
- Course and enrollment management.
- Payment and receipt management.
- Driving licence application tracking.
- Driving practice session management.
- Administrative dashboard.

## Tech Stack

- Frontend: React, TypeScript, Vite, Tailwind CSS v4, Shadcn/UI, Redux Toolkit and RTK Query. See the [frontend README](frontend/README.md).
- Backend: Node.js, Express.js, TypeScript.
- Database: MongoDB, Mongoose.
- Public media: Cloudinary.
- Validation: Zod.
- Dependency Injection: TSyringe.
- Authentication: JWT, bcrypt.
- Testing: Vitest, Supertest.
- Package Manager: pnpm.
- Architecture: Modular Monolith and Clean Architecture.

## Backend Architecture

The backend follows a feature-based modular architecture with
separation of responsibilities across:

- Domain
- Application
- Infrastructure
- Presentation

Shared infrastructure provides database connectivity, dependency
injection, validation, error handling, logging and authentication.

## Getting Started

### Prerequisites

- Node.js 22.12.0 or a compatible supported version.
- pnpm 12.15.0.
- MongoDB configured as a replica set.
- Git.

A MongoDB replica set is required for transaction-based operations.

### Installation

Run the following commands from the project root:

```bash
cd backend
pnpm install --frozen-lockfile
```

### Environment Configuration

Create a `.env` file using `backend/.env.example` as a reference.

Configure the required database connection, JWT secrets, client
origin and other environment variables.

Never commit actual environment files or credentials.

The LGD API key is optional for normal application startup and
is required only when using the LGD API fetcher.

### SMS OTP development configuration

SMS defaults to `disabled`. The following are safe configuration choices for local development and automated tests.

| Runtime | `SMS_PROVIDER` | `SMS_DEV_SHOW_OTP` |
| --- | --- | --- |
| Development | `disabled` or `mock` | `false` |
| Development, explicit terminal display | `mock` | `true` |
| Test | `disabled` or `fake` | `false` |
| Production | `disabled` | `false` |

Plaintext OTP terminal display requires `NODE_ENV=development`, `SMS_PROVIDER=mock` and `SMS_DEV_SHOW_OTP=true`. The mock displays a masked phone number and returns simulated acceptance. Real handset delivery is unavailable. The fake provider is test-only, with controlled outcomes and bounded in-memory recordings. Simulation providers are rejected in production, and the development mock is rejected in test runtimes.

When enabling the OTP graph, supply a dedicated `OTP_HASH_SECRET` in the required 64-character hexadecimal format, separate from JWT secrets, and a compatible `EMAIL_OTP_PROVIDER`. Development supports `mock` or configured `smtp`; tests use `fake`; production SMTP requires validated settings. Keep all actual values in the local environment configuration. Production 2Factor SMS integration remains pending in Phase 7.3B.

Phase 7.3A is complete and approved. Keep student registration disabled for production until the revised workflow, controlled database rollout and security prerequisites are completed. See [OTP architecture](docs/ARCHITECTURE.md#phase-73a--revised-sms-otp-infrastructure) and [project status](docs/PROJECT_STATUS.md#phase-73a-otp-infrastructure-completion).

### Start Development Server

From the backend directory:

```bash
pnpm dev
```

Default API base URL:

```text
http://localhost:5000/api/v1
```

### Build and Start

```bash
pnpm build
pnpm start
```

## Master Data Module

The master-data module provides reusable reference data for
student registration and other business modules.

### Static Master Data

- Gender
- Blood group
- Relationship type
- Residence type

### Dynamic Master Data

- Educational qualifications
- Vehicle classes

Dynamic master data can be managed by authorized Super Admin users.

### Geographical Master Data

The geographical hierarchy is stored in the `locations` collection.

```text
Country
└── State
    └── District
        └── Sub-district
            ├── Village
            └── Town
```

The current verified geographical hierarchy covers Kerala, India.

Country records are imported from FIRST.org, while Kerala location
records are prepared from Local Government Directory datasets.

### Verified Seed Data

| Location Type | Records |
|---------------|--------:|
| Countries | 249 |
| States | 1 |
| Districts | 14 |
| Sub-districts | 78 |
| Villages | 1439 |
| Towns | 331 |
| Total | 2112 |

These counts represent the verified development dataset snapshot,
not guaranteed counts for future dataset releases.

## Database Seeding

Run the following commands from the backend directory after
configuring the database connection.

### Create Super Admin

```bash
pnpm seed:admin
```

### Seed Dynamic Master Data

```bash
pnpm seed:master-data
```

### Seed Countries

```bash
pnpm seed:countries
```

### Prepare Kerala LGD Dataset

Place the required raw datasets in the LGD raw dataset directory.

```bash
pnpm prepare:lgd 32
```

### Seed Kerala Locations

```bash
pnpm seed:locations 32
```

Country records must be seeded before geographical location records.

The location seeder uses MongoDB transactions and preserves existing
records instead of overwriting them.

For detailed dataset preparation instructions, refer to:

[LGD Dataset Documentation](backend/datasets/lgd/README.md)

## Master Data API

Base path:

```text
/api/v1/master-data
```

### Authenticated Dropdown Endpoints

| Method | Endpoint |
|--------|----------|
| GET | /genders |
| GET | /blood-groups |
| GET | /relationship-types |
| GET | /residence-types |
| GET | /qualifications |
| GET | /vehicle-classes |

### Geographical Endpoints

| Method | Endpoint |
|--------|----------|
| GET | /countries |
| GET | /states?countryId={id} |
| GET | /districts?stateId={id} |
| GET | /sub-districts?districtId={id} |
| GET | /villages?subDistrictId={id} |
| GET | /towns?subDistrictId={id} |
| GET | /pincode/:pincode |

Geographical parent IDs are internal MongoDB location IDs,
not official LGD codes.

### Super Admin Endpoints

| Method | Endpoint |
|--------|----------|
| GET | /admin/options |
| POST | /admin/options |
| PATCH | /admin/options/:id |
| PATCH | /admin/options/:id/status |

Master-data retrieval requires authentication.

Active Staff and Student accounts can retrieve reference data
before completing profile verification.

Administrative operations require the appropriate Super Admin
authorization and verification status.

## External Services

| Service | Purpose |
|---------|---------|
| FIRST.org | Country reference data |
| Local Government Directory | Geographical reference data |
| Postal PIN Code API | India-wide PIN code lookup |

### Postal PIN Code Lookup

The postal service supports:

- Six-digit Indian PIN code validation.
- Multiple post offices for a single PIN code.
- External response schema validation.
- Response normalization.
- Request timeout handling.
- In-memory caching.
- Concurrent request deduplication.

Cache configuration:

- TTL: 24 hours.
- Maximum entries: 1000.
- Eviction policy: Least Recently Used (LRU).

The cache is process-local and is cleared when the application
restarts.

Postal responses are not automatically mapped to LGD location IDs.

External service availability and data accuracy depend on the
respective providers.

## Testing

Run the following commands from the backend directory:

```bash
pnpm typecheck
pnpm typecheck:scripts
pnpm typecheck:tests
pnpm test
```

The existing automated regression suite contains 62 tests across
6 test files.

Master-data functionality has additionally been verified through
manual API checks, dataset validation, seeding verification and
transaction rollback verification.

Use a dedicated test database when running automated tests.

## Dependency Security

The application separates runtime dependencies from development
and dataset preparation dependencies.

- Mongoose: 9.13.4.
- ExcelJS: 4.4.0, development dependency.
- csv-parse: 7.0.3, development dependency.

ExcelJS transitive dependency overrides are maintained in
`backend/pnpm-workspace.yaml`.

Run dependency audits using:

```bash
pnpm audit --prod
pnpm audit
```

As of the verification performed on 2026-12-11:

- Production dependency audit: No known vulnerabilities reported.
- Full dependency audit: One moderate development-only vulnerability.

The remaining advisory affects Glob through the ExcelJS dependency
tree (GHSA-c6wh-w8c3-cv3g).

Dataset preparation dependencies are excluded from production-only
installations. Dataset preparation should be performed in a trusted
environment using trusted input files.

The compiled backend has been verified to start successfully with
production-only dependencies using the development environment
configuration.

Dependency audit results do not guarantee complete application
security and should be reviewed regularly.

## Current Limitations

- Geographical hierarchy coverage is currently limited to Kerala.
- Nationwide LGD dataset reconciliation is deferred.
- Postal PIN code lookup depends on an external service.
- Postal cache is process-local and is not shared between instances.
- Dataset preparation and seeding require development dependencies.
- Existing geographical records are not automatically synchronized
  with newer LGD releases.
- Dedicated automated master-data test coverage is pending.

## Project Status

Under active development.

Authentication and master-data functionality are implemented.
Additional driving school business modules will be developed
incrementally.
