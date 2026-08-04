# WatchWeft

WatchWeft is an open-source, self-hostable monitoring platform for supported public web pages, GitHub resources, and public app listings. It captures normalized snapshots, computes deterministic line-level and optional visual diffs, evaluates transition-based alert rules, and delivers notifications reliably through an auditable outbox.

## Core Capabilities

- **Public Web Pages & Rendered Pages**: Fast HTTP static captures (`WEB_STATIC`) with optional interactive click-to-select element targeting (`VisualSelectorPicker`) and isolated Playwright capture support (`WEB_PLAYWRIGHT` via `browser-worker` and `egress-proxy`).
- **GitHub Monitoring**: Tracks repository metadata and releases (`GITHUB_REPOSITORY`), user profiles and repositories (`GITHUB_PROFILE`), conditional `ETag` / `304 Not Modified` caching, rate-limit backoff, and verified `X-Hub-Signature-256` webhooks.
- **App Catalogue Monitoring**: Structured tracking for Apple App Store (`APP_APPLE_STORE`), F-Droid (`APP_FDROID`), and best-effort experimental Google Play listing extraction (`APP_GOOGLE_PLAY_EXPERIMENTAL`).
- **Deterministic Rules & Diffs**: First valid captures establish a baseline without firing alerts. Twelve rule types evaluate state transitions (price drops in decimal currency arithmetic, percentage drops, numeric thresholds, keyword appearance/disappearance, version increases, stock availability, and GitHub events) with cooldowns and re-arm hysteresis.
- **Auditable Notifications**: AES-256-GCM encrypted channel credentials (`IN_APP`, `DISCORD`, `TELEGRAM`, `EMAIL`, HMAC-signed `WEBHOOK`, and `WEB_PUSH`), transactional outbox creation on rule fire, and worker retry tracking.
- **Built-in Demo & Self-Service Controls**: Public sample walkthrough at `/demo`, local database demo seed script (`pnpm seed:demo`), per-user display timezone selection, GDPR-friendly JSON account export excluding encrypted secrets, and `/status` operational health metrics.

## Architecture

```mermaid
flowchart LR
  User[Browser User] -->|HTTPS| Web[Next.js Web App]
  Clerk[Clerk Auth + Svix] --> Web
  GitHub[GitHub Webhooks] --> Web
  Web --> PG[(PostgreSQL + pg-boss)]
  Worker[Persistent Scheduler & Queue Worker] --> PG
  Worker -->|Static Web, GitHub, App Stores| SSRF[SSRF-Safe Transport]
  Worker -->|HMAC Signed Job| BW[Isolated Browser Worker]
  BW -->|HTTP/HTTPS Only| Proxy[Egress Proxy]
  Worker -->|Encrypted Outbox Dispatch| Channels[Discord, Telegram, Email, Webhook, Web Push]
```

## Workspace Layout

- `apps/web`: Next.js user interface, Clerk auth boundary, thin API route handlers, and sandboxed preview picker.
- `apps/worker`: Persistent `pg-boss` scheduler, host-lease pacing, notification outbox dispatcher, and health endpoint.
- `packages/core`: Text/JSON normalization, SHA-256 hashing, selector resilience, decimal/version/rule evaluators, and PNG pixelmatch diffing.
- `packages/security`: SSRF IPv4/IPv6/mapped-IPv6 pinning transport, allowlist HTML sanitizer, preview iframe postMessage verification, HMAC signing, and AES-256-GCM secret keyring.
- `packages/adapters`: Capture adapters and unified registry (`WEB_STATIC`, `WEB_PLAYWRIGHT`, GitHub, Apple App Store, F-Droid, Google Play Experimental).
- `packages/db`: Drizzle ORM schemas, SQL migrations, owner-scoped repositories, and local PNG artifact store.
- `packages/notifications`: Transactional outbox provider dispatchers.
- `browser-worker`: Standalone non-root Playwright worker and egress proxy for dynamic page isolation.

## Quick Start (Local Development)

### Prerequisites

- Node.js `>= 24.0.0`
- pnpm `>= 12.0.0`
- Docker Desktop or local PostgreSQL 17

### Setup Steps

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Copy environment placeholders and configure keys (see `.env.example`):

   ```bash
   cp .env.example .env
   ```

3. Start PostgreSQL and run migrations:

   ```bash
   docker compose up -d postgres
   pnpm db:migrate
   ```

4. Optionally seed sample demo monitors (`demo_seed_user`):

   ```bash
   pnpm seed:demo
   ```

5. Start the web app and background worker in separate terminals:

   ```bash
   pnpm dev
   pnpm dev:worker
   ```

6. Open `http://127.0.0.1:3000` in your browser, or visit `http://127.0.0.1:3000/demo` immediately to explore the sample walkthrough without signing in.

## Docker Self-Hosting

Run PostgreSQL, web server, and worker together:

```bash
docker compose --profile app up -d --build
```

To enable isolated Playwright captures (`WEB_PLAYWRIGHT`), set `WORKER_SIGNING_SECRET`, configure `BROWSER_WORKER_URL=http://browser-worker:4020` and `CAPTURE_EGRESS_PROXY_URL=http://egress-proxy:3128`, and include the `browser` profile:

```bash
docker compose --profile app --profile browser up -d --build
```

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for secret management, backups, key rotation, and worker sizing.

## Verification Commands

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm verify:env
pnpm db:migrate
pnpm test
pnpm build
```

Note on Windows PowerShell: unset `NODE_ENV` before running `pnpm build` so Next.js uses production optimization cleanly.

## Documentation

- [Milestone Checklist](docs/MILESTONES.md)
- [Supported Sources & Limitations](docs/SOURCE_SUPPORT.md)
- [Operations Runbook](docs/OPERATIONS.md)
- [Security Policy](SECURITY.md)
- [Threat Model](docs/THREAT_MODEL.md)
- [ADR 0002: Security & Isolation Boundaries](docs/ADRs/0002-security-and-isolation-boundaries.md)

## Known Limitations

- **Supported Public Targets Only**: WatchWeft monitors supported public endpoints. It never bypasses paywalls, logins, or CAPTCHAs / anti-bot gates (`BLOCKED_BY_TARGET` stops checks visibly).
- **Google Play Public Listings**: Marked Experimental because there is no official universal public Play Store API; missing fields are never guessed.
- **GitHub Public Events**: Upstream public event streams cover recent history only and may arrive delayed; conditional repository and release checks provide higher accuracy.
- **Webhook Delivery Semantics**: Generic HTTPS webhooks provide at-least-once delivery with HMAC timestamps unless the receiver deduplicates delivery IDs.
- **Dynamic Browser Rendering**: Requires deploying the isolated `browser-worker` and `egress-proxy` containers; without isolation configured, `WEB_PLAYWRIGHT` fails closed (`BROWSER_ISOLATION_UNAVAILABLE`).

## License

Licensed under the Apache License 2.0. See [LICENSE](LICENSE).
