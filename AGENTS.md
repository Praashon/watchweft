# AGENTS.md — WatchWeft Engineering Contract

This file contains mandatory instructions for every AI coding agent and human contributor working in this repository. The authoritative product and architecture scope is in `WATCHWEFT_BLUEPRINT.md`. Read that file before implementing features.

## 1. Mission

Build WatchWeft: an open-source, self-hostable monitoring platform for supported public web pages, app-catalogue listings and GitHub resources. It uses normalized captures, transition-based rules, an auditable diff timeline and reliable notifications.

The project name is provisional. Do not create logos, domains or paid brand assets until the owner completes a name/trademark/domain availability check.

## 2. Mandatory working rules

1. Read `WATCHWEFT_BLUEPRINT.md`, the relevant ADRs and existing code before changing anything.
2. Work milestone by milestone. Do not implement the whole platform in one pass.
3. Before coding, state the exact scope, files expected to change, tests to add and security implications.
4. Do not silently drop a promised feature. If a requirement is deferred, record it in the milestone checklist and explain why.
5. Do not invent provider capabilities, API limits, Clerk entitlements or free-tier guarantees. Verify current official documentation before relying on them.
6. Do not introduce unnecessary infrastructure. PostgreSQL is the source of truth; pg-boss is the initial queue; Redis is optional.
7. Keep route handlers thin. Put business logic in services and source/network logic in adapters.
8. Prefer small, reviewable commits and explicit migrations. Do not rewrite unrelated modules.
9. Never claim a feature is complete until its tests, failure states and documentation are complete.
10. Do not weaken security controls or tests to make a build pass. Raise the issue and propose a safe alternative.

## 3. Technology and code standards

- TypeScript strict mode. No `any`, `@ts-ignore`, unvalidated casts or unsafe `unknown` handling without a documented boundary.
- Validate environment variables, HTTP inputs, query parameters, route params, persisted rule configurations and adapter outputs with Zod.
- Use the package manager and lockfile already selected by the repository (pnpm in the proposed workspace). Do not mix package managers.
- Pin dependency versions through the lockfile. Use maintained stable releases and check compatibility before upgrades.
- Use Drizzle migrations; never mutate production schema manually.
- Use PostgreSQL `numeric` / decimal strings for money. Do not use floating-point values for price thresholds.
- Use UTC timestamps in storage. Convert to the user's timezone only at presentation time.
- Use structured logs with correlation IDs. Never log tokens, cookies, decrypted webhook URLs, authorization headers or full secret-bearing environment values.
- Add comments for non-obvious security and concurrency decisions, not comments that merely repeat the code.
- Ensure all new UI has loading, empty, error, success and disabled states appropriate to the interaction. Preserve keyboard accessibility and responsive behavior.

## 4. Security invariants — never bypass

### 4.1 User-controlled URLs and SSRF

- Every outbound request to a user-controlled target must use the central SSRF-safe transport.
- Never call raw `fetch()`, `axios`, `undici.request()` or Playwright navigation directly with a user-provided URL outside the approved transport boundary.
- Permit only HTTP/HTTPS and approved ports.
- Reject URL credentials and unsafe schemes.
- Resolve and classify all A/AAAA answers; reject private, loopback, link-local, metadata, CGNAT, multicast, reserved, documentation and other non-public ranges, including IPv6 and mapped IPv6.
- Prevent DNS rebinding by pinning the actual network connection to a validated destination or enforcing policy through a trusted egress proxy. A preflight DNS lookup alone is not enough.
- Disable automatic redirects; validate every redirect hop and retry destination.
- Enforce timeouts, response streaming caps, decompressed-size limits and MIME allowlists.
- Apply the same controls to custom webhook destinations.

### 4.2 Playwright

- Treat every target page as hostile.
- Run browser jobs in a separate non-root container/VM with restrictive seccomp and network egress policy.
- Do not mount the Docker socket or host directories and do not pass application/database/Clerk/channel secrets to the browser worker.
- Block private/internal/metadata destinations at the network layer.
- Disable service workers unless a reviewed requirement justifies them.
- Use browser-context routing as an additional control, never as the only SSRF boundary.
- Apply per-job CPU, memory, process, response-size and time limits.
- If production network isolation cannot be configured, keep arbitrary public Playwright capture disabled.

### 4.3 Preview iframe and selector messages

- Sanitize HTML with a maintained allowlist sanitizer.
- Strip scripts, active embeds, forms, meta refresh, inline event handlers, dangerous URL schemes and unsafe SVG/CSS surfaces.
- Do not load external resources directly in the user's browser unless through a controlled proxy.
- Render with `sandbox="allow-scripts"` and without `allow-same-origin`, top navigation, forms or popups.
- Prefer a separate preview origin without application cookies.
- Parent message handler must validate `event.source`, a per-preview random nonce, message schema/type and payload size. Do not trust `origin === "null"` as authentication.
- Never expose Clerk tokens, secrets or user session data to preview content.
- A stale or ambiguous selector must become a review-required state; never silently select another element.

### 4.4 Authentication and tenant isolation

- Derive user identity from the verified server-side session, never from a request body.
- Every monitor, rule, run, snapshot, event, channel and delivery query must enforce owner scope in SQL.
- Test read, update and delete IDOR for every resource type.
- Verify Clerk webhooks with Svix and GitHub webhooks with `X-Hub-Signature-256`.
- Persist webhook provider event IDs and make processing idempotent.
- Internal worker endpoints require authenticated, timestamped, signed requests and constant-time signature comparison.
- Do not expose stack traces, decrypted credentials or internal secrets in API errors.

### 4.5 Secret handling

- Encrypt notification credentials and integration secrets at rest with AES-256-GCM or an approved envelope-encryption system.
- Use unique random IVs and record key versions for rotation.
- Keep encryption keys in deployment secrets, never in source control or the database.
- Return masked secret previews only. Provide rotate/revoke operations.
- Add secret scanning to CI.

## 5. Functional invariants

1. The first valid capture is a baseline; it does not fire change alerts by default.
2. Every attempt is represented in `monitor_runs`, including failed and unchanged attempts.
3. A snapshot is immutable after creation.
4. Rules fire on state transitions, not on every poll where a condition remains true.
5. Rules support deduplication, cooldown and re-arm semantics.
6. Version comparisons must not be plain lexicographic string comparisons.
7. Unknown currency or ambiguous numeric values must not be guessed.
8. Unsupported source, blocked page, parser failure or missing selector must be shown explicitly.
9. GitHub public events are incomplete and delayed; never promise every event or real-time delivery.
10. Google Play public listing parsing is experimental unless a supported official public API becomes available. Android Publisher API is not a universal public catalogue API.
11. Notifications use a transactional outbox and durable attempt states.
12. Generic webhooks are at-least-once unless the receiver/provider supports idempotency; document this.
13. No feature may claim “any app,” “every GitHub update,” “instant,” “unlimited,” or “free forever.”

## 6. Architecture boundaries

- `apps/web`: Next.js user interface and thin API route handlers.
- `apps/worker`: persistent scheduler and queue consumers.
- `packages/core`: pure types, normalization, hashing, diffing and rule evaluation.
- `packages/adapters`: static web, Playwright result, app-store and GitHub adapters.
- `packages/db`: Drizzle schema, migrations, repositories and transaction helpers.
- `packages/security`: SSRF-safe transport, IP classification, cryptography, webhook verification and policy validation.
- `packages/notifications`: transactional outbox and provider dispatch.
- `browser-worker`: isolated Playwright execution only; no database or application secrets.

Keep boundaries understandable. Do not create a separate package for every file.

## 7. Job and transaction rules

- Use PostgreSQL-backed pg-boss for the initial job queue.
- Use stable idempotency keys for monitor checks, webhook events, diff events and notification outbox rows.
- Use row-level claims / `FOR UPDATE SKIP LOCKED` or the queue's documented mechanism for competing workers.
- Do not hold a database transaction open while performing network I/O.
- Apply per-host leases and request spacing across monitors.
- Honor upstream `Retry-After`; classify retryable vs permanent failures.
- Use capped exponential backoff with jitter.
- Write run, snapshot, diff, rule-state transition and outbox changes transactionally.
- Never make GitHub Actions the core scheduler or production browser worker for arbitrary URLs.

## 8. Database and migration rules

- Model rules separately from monitors so multiple rules can exist per monitor.
- Keep snapshots immutable and separate from run records.
- Include unique constraints for scheduled run keys, webhook delivery IDs, diff event keys and notification dedupe keys.
- Index owner-scoped queries, due monitors, monitor histories and pending outbox rows.
- Use nullable `sent_at`; only set after confirmed successful delivery.
- Add retention cleanup only after foreign-key and audit retention behavior is specified.
- Every migration must be tested from an empty database and against the previous schema version where practical.

## 9. Testing requirements

For each feature, add appropriate tests before declaring it done.

### Required unit coverage
- SSRF IP classification for IPv4/IPv6/mapped IPv6.
- DNS rebinding, mixed DNS answer and redirect-to-private address.
- Timeout, body-size and MIME enforcement.
- Preview sanitizer and `postMessage` source/nonce/schema validation.
- Selector uniqueness, fallback and ambiguity handling.
- Unicode/whitespace normalization and deterministic hashes.
- Decimal price and currency behavior.
- Version comparison.
- Rule threshold crossing, re-arm, cooldown and dedupe.
- AES-GCM roundtrip, invalid tag and key rotation.
- Webhook signature, replay window and duplicate delivery.

### Required integration / E2E coverage
- Clean migrations.
- Multiple workers cannot duplicate one scheduled monitor run.
- Per-host throttling spans monitors and tenants.
- Transactional outbox atomicity.
- Retry after simulated worker crash.
- Full tenant isolation for each resource.
- Sign in, create static monitor, choose selector, baseline, simulate change, display diff, trigger rule and record notification state.
- Selector removal / ambiguity produces a review-required status.

### Commands

Use repository scripts where defined. At minimum, each milestone must pass the equivalent of:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

If a script name differs, document the correct command in `README.md` and use it consistently. Do not claim that tests passed unless they were actually run and their exit status was checked.

## 10. GitHub Actions and contribution safety

- CI workflows must use least-privilege `permissions`.
- Pin third-party actions to reviewed immutable commit SHAs where practical.
- Do not expose secrets to untrusted pull-request code.
- Do not run arbitrary fork PR code with write tokens or production secrets.
- Enable dependency update review, secret scanning and CodeQL or equivalent static analysis.
- Browser CI should use controlled fixtures / test hosts, not arbitrary user URLs.
- GitHub Actions is for CI and controlled test automation. Production scheduling must use the persistent worker.

## 11. Documentation requirements

Update documentation whenever behavior changes:

- `README.md`: project summary, screenshots, feature status, stack, local setup, demo, architecture link and limitations.
- `WATCHWEFT_BLUEPRINT.md`: change decisions only through reviewed updates / ADRs.
- `SECURITY.md`: supported reporting channel, response expectations and known deployment requirements.
- `docs/SOURCE_SUPPORT.md`: each source, data fields, API, polling limits, reliability and unsupported cases.
- `docs/OPERATIONS.md`: Docker deployment, secrets, backup/restore, retention, worker sizing and egress requirements.
- `docs/ADRs/`: significant technology, security, data model or scope changes.

Never copy current vendor free-tier limits into user-facing promises without an update date and source link.

## 12. Milestone execution protocol

For each milestone:

1. Read the relevant blueprint sections and current code.
2. Present a short implementation plan and any material assumptions.
3. Implement only the milestone scope.
4. Add unit/integration/E2E tests for success, failure, permission and abuse cases.
5. Run formatting, lint, typecheck, tests and production build.
6. Inspect the final diff for accidental secrets, unsafe network calls, unscoped queries and dead code.
7. Update docs and the milestone checklist.
8. Report precisely what is complete, what is not, commands run, results, known limitations and next milestone.

If a requirement cannot be safely implemented, do not fake it or silently skip it. Stop that part, explain the blocker and propose the smallest safe alternative.

## 13. Initial coding-agent assignment

**Start with Milestone 0 only.** Do not implement scraping, the DOM picker, notifications or app-store adapters yet.

Deliver:

- pnpm workspace and strict TypeScript configuration;
- Next.js app skeleton;
- worker app skeleton with health check;
- PostgreSQL Docker Compose service with persistent volume;
- Drizzle connection and empty initial migration setup;
- CI workflow for format, lint, typecheck, tests and build;
- `.env.example` with placeholders only;
- minimal README with reproducible local setup;
- security / operations document skeletons;
- a clean verification report.

Do not proceed to Milestone 1 until Milestone 0 passes all gates.
