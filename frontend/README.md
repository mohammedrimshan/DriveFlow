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

## Source layout

Use kebab-case filenames, PascalCase component names, and the `@/` alias for `src/`.

| Location | Responsibility |
| --- | --- |
| `src/app/` | Route composition and loading or unavailable states |
| `src/features/landing/` | VAHAN landing page, sections, and content |
| `src/features/auth/` | Sign-in page and client-side validation |
| `src/shared/` | Shared components, animations, route constants, messages, and utilities |
| `src/styles/` | Global design tokens and the scoped VAHAN public theme |
| `src/assets/` | Local logos and lane animation |

The public theme is scoped independently of future ERP dashboard themes. React lazy loading splits the landing and sign-in routes, keeping form dependencies off the landing route. Motion uses `LazyMotion`. The viewport-triggered Lottie player preserves the lane's layout with a static poster while loading and under reduced motion. The lane animation was authored for DriveFlow because the reference asset's reuse rights could not be verified. The runtime logo uses lossless WebP with verified decoded pixel equivalence. The original reference PNG remains in `src/assets/logos/`.

## Verified baseline

Independent terminal verification passed TypeScript, ESLint, the production build, frozen install, and the security audit. The audit reported no known dependency vulnerabilities. Entry JavaScript fell from **738.96 kB to 378.60 kB**, and its gzipped size fell from **234.12 kB to 127.21 kB**. Production latency remains unmeasured.

## Upcoming implementation

1. Redux Toolkit store and typed custom hooks.
2. Theme state management.
3. Axios clients and interceptors.
4. RTK Query with a custom Axios base query.
5. Backend authentication integration.
6. Protected routes and role-based layouts.
7. Student self-registration.

RTK Query replaces the earlier TanStack Query plan and will own server state and API caching. Redux Toolkit will hold global client and UI state. [Project status](../docs/PROJECT_STATUS.md) · [Architecture](../docs/ARCHITECTURE.md)
