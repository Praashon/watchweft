# ADR 0001: Baseline Architecture, Licensing, Deployment Target, and Design System

- **Status:** Accepted
- **Date:** 2026-11-26
- **Milestone:** Milestone 0

## Context

WatchWeft needs a durable, auditable engineering baseline before adding authentication, outbound target transport, rule evaluation, background scheduling, or notification delivery.

## Decisions

1. **License (Apache License 2.0):** Adopted Apache-2.0 (`LICENSE` and SPDX file headers) to provide permissive open-source reuse alongside an explicit patent grant.
2. **Modular Monolith with Persistent Worker:** Structured as a `pnpm` workspace separating `apps/web` (Next.js App Router) from `apps/worker` (persistent Node.js process) and `packages/db` (PostgreSQL via `pg` and Drizzle ORM). PostgreSQL is the single mandatory datastore (`pg-boss` in Milestone 4; Redis remains optional).
3. **Deployment Target (Docker Compose on VPS / Cloud VM):** Target deployment runs containerized persistent services rather than serverless-only hobby platforms, avoiding commercial-use restrictions and supporting persistent workers plus future isolated browser egress enforcement.
4. **Authentication Boundary:** Clerk will be integrated in Milestone 1 behind a thin application auth interface so self-hosters can swap providers without rewriting domain services.
5. **Modular Design System Tokens:** UI styling uses modular CSS custom properties (`apps/web/src/styles/tokens.css`) paired with Tailwind CSS v4, IBM Plex Sans, and IBM Plex Mono. Light theme is default with a disciplined crimson accent (`#C81E1E`), paired with a calibrated dark theme (`#E53935`), zero gradients, zero neon saturation, and zero decorative emojis or sparkle icons.

## Consequences

- All workspace packages enforce TypeScript strict mode (`no-explicit-any`, `ban-ts-comment`) and Zod environment validation.
- TypeScript is pinned to `5.9.3` and ESLint to `9.39.5` for compatibility with `typescript-eslint` and `eslint-config-next`.
- Future milestones implement scoped vertical slices incrementally while preserving these boundaries.
