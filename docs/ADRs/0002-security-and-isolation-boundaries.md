# ADR 0002: Security and Isolation Boundaries

- **Status**: Accepted
- **Date**: 2026-11-26

## Context

Monitoring user-supplied web pages, custom notification webhooks, and interactive browser previews combines high-risk SSRF surfaces, untrusted HTML rendering, and sensitive tenant credentials inside one multi-tenant application. Ad-hoc per-route validation checks are fragile and prone to DNS rebinding, redirect bypasses, or XSS escalation.

## Decision

WatchWeft isolates high-risk capabilities across four non-bypassable architectural boundaries:

1. **Single SSRF-Safe Transport (`@watchweft/security`)**:
   Every outbound request to user targets and webhook destinations must execute via `safeFetch` / `safePostJson`, which pin verified public IPs into `undici`'s socket lookup callback, re-validate every manual redirect hop, enforce timeouts, byte limits, and MIME allowlists.
2. **Process & Network Isolation for Playwright (`browser-worker` + `egress-proxy`)**:
   Chromium runs in a separate unprivileged container connected only to an internal Docker network (`browser-isolated`) with outbound web traffic funneled through `egress-proxy`. No PostgreSQL credentials, encryption keys, or auth secrets exist in `browser-worker`. Requests from `apps/web` / `apps/worker` use timestamped HMAC headers (`WORKER_SIGNING_SECRET`). Without isolation configured, Playwright capture fails closed.
3. **Sandboxed Preview Iframe Without `allow-same-origin`**:
   HTML selector previews are sanitized and wrapped with a strict nonce-gated CSP before rendering in `sandbox="allow-scripts"`. The parent window enforces `event.source`, message schema validation, payload bounds, and constant-time cryptographic nonce matching.
4. **Envelope-Encrypted Secrets & SQL-Scoped Tenancy**:
   All channel secrets are encrypted using AES-256-GCM with AAD binding (`ownerId:channelType:keyVersion`) and unique random 96-bit IVs. All database access queries include explicit SQL owner predicates, and `GET /api/account/export` selects non-secret channel metadata only.

## Consequences

- Adding any new outbound source adapter or notification provider automatically inherits SSRF defense-in-depth by depending on `@watchweft/security`.
- Deploying `WEB_PLAYWRIGHT` in production requires running the companion `browser-worker` and `egress-proxy` containers; local single-node dev remains simple and safe with `WEB_STATIC`, GitHub, and App Store adapters enabled by default.
