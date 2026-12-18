# DriveFlow frontend

VAHAN Driving School is the public-facing brand. The landing page at `/` and sign-in page at `/login` were migrated from the Claude reference project. Sign-in validates input locally. Backend authentication, student registration, and password recovery still await integration.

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

Generation checks cover protected responses and errors, including reads with refresh disabled, mutations, and replays. Confirmed expiration invalidates pending account requests, while temporary refresh errors leave the session valid. Only explicitly opted-in protected reads can replay. Browsers can process a stale response's `Set-Cookie` headers independently. The backend rotates the refresh hash atomically, and logout revocation requires the current hash. A logout racing a rotation can present the old hash and miss the revocation. Multiple tabs require coordination or backend guarantees that revoke the old session even when refresh rotates concurrently.

## Upcoming implementation

Phase 4.5A and Phase 4.5B are approved with 27 HTTP tests passing. Phase 4.5C is independently verified with 14 RTK Query tests passing. Phase 4.6 adds a cold-client regression. The HTTP and RTK Query suites use mocked transport and disable dotenv loading. From `frontend/`, run:

```powershell
pnpm exec node --test tests/http-foundation.test.mjs
pnpm exec node --test tests/rtk-query.test.mjs
```

The normal and registration API slices use the same Axios base-query implementation with independent clients and cache boundaries. Inject real endpoints into the appropriate slice as features are approved. Query results expose a validated success envelope with serializable data and normalized errors. Normal unused cache retention is 60 seconds and registration retention is zero. Automatic focus/reconnect refetch, polling, persistence and network retries are disabled by default.

Phase 4.6 loads Axios and the relevant guarded client when a query needs transport, while Redux and session coordination initialize synchronously. Cancellation and generation checks run before dispatch after the dynamic import. Entry JavaScript is 470.38 kB (157.30 kB gzipped), and public route JavaScript transfer is approximately 23 kB lower in local cold-load gzip browser checks. The first API operation incurs the client chunk load. Production latency remains unmeasured.

Use the store's `runAccountCacheTransition` for login, logout and replacement and `runRegistrationCacheTransition` for draft changes. They reset, abort and block affected cache operations before cookie changes and reopen only on successful authenticated/active-draft outcomes. Use independent reset functions for explicit invalidation. Mount session-specific screens only while that session is valid and read current-generation data. Use ephemeral Axios services for passwords, OTPs and CAPTCHA tokens so raw credentials never enter RTK Query arguments or Redux action metadata. Cache only necessary student information and use synthetic data with development DevTools.

1. Independently verify and approve Phase 4.6.
2. Record Frontend Git Milestone 2 after approval.
3. Prepare live authentication verification.
4. Integrate backend authentication.
5. Implement protected routes and role-based layouts.
6. Integrate student self-registration.

RTK Query replaces the earlier TanStack Query plan and owns server state and API caching. Redux Toolkit serves shared client state. [Project status](../docs/PROJECT_STATUS.md) · [Architecture](../docs/ARCHITECTURE.md)
