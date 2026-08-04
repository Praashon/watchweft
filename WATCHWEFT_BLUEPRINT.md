# WatchWeft — Product Blueprint, Architecture, Security & Delivery Plan

> **Document status:** Architecture proposal / implementation contract  
> **Version:** 1.0  
> **Prepared:** 26 November 2026  
> **Working name:** **WatchWeft**  
> **Repository slug suggestion:** `watchweft`  
> **Tagline:** Track the changes that matter.

---

## 0. Naming decision and project positioning

The original working name **DiffWatch** should be retired before creating a public repository. An active product at [diff.watch](https://diff.watch/) already offers website-change monitoring with overlapping concepts such as selected CSS elements, change detection, diffs and webhooks. **PagePulse** is also used by existing products and extensions in the website-monitoring space. Reusing either name would create avoidable confusion.

This specification therefore uses **WatchWeft** as a provisional working name. A preliminary exact-name web search did not surface an obvious website-monitoring product under that exact name. This is **not** legal clearance, a trademark search, or confirmation that the `.com` domain or GitHub organization/repository name is available. Before public launch, check relevant trademark registries, GitHub, npm, PyPI, app stores, domains and social handles. If a meaningful conflict appears, rename before building brand assets.

### Product definition

WatchWeft is an open-source, self-hostable monitoring platform that turns changes from supported public web pages, application catalogues and GitHub resources into normalized snapshots, diffs, conditional events and user-controlled notifications.

It is not an unrestricted crawler, a CAPTCHA bypass service, a universal application API, or a guarantee of instantaneous discovery. It should make supported monitoring reliable, observable and understandable.

### Why this can be a strong portfolio project

The individual feature idea is not unprecedented. Projects such as [changedetection.io](https://github.com/dgtlmoon/changedetection.io) already provide open-source website monitoring and have an established user base. The differentiator should therefore be the **unified monitoring model across web pages, public app-store metadata and GitHub resources**, combined with a secure point-and-click DOM selector, explicit rule state transitions, a traceable event timeline and a practical self-hosting experience.

Do not claim that the category is empty or that this is the first product of its kind. Build a better-engineered, well-documented implementation and show the engineering evidence.

---

## 1. Goals, non-goals and product promises

### 1.1 Goals

1. Let a user monitor a supported public web page, a supported public app listing, or a supported GitHub resource.
2. Let a user visually select a specific DOM element on a sanitized preview when the source is a web page.
3. Normalize captures into a shared model so common diffing, rule evaluation, history and notification logic can be reused.
4. Support precise trigger rules instead of sending an alert for every irrelevant page change.
5. Preserve a useful history of checks, snapshots, diffs, alerts and failures.
6. Dispatch notifications reliably with visible delivery status and retry history.
7. Make the entire core application runnable locally using Docker Compose.
8. Keep external infrastructure optional where practical and make operational costs visible rather than promising permanent free hosting.
9. Build security controls for user-supplied URLs, browser rendering, credentials, webhook destinations and tenant isolation into the architecture from the beginning.
10. Make unsupported or blocked sources fail visibly and honestly.

### 1.2 Non-goals

- Monitoring every website, app store, mobile app, private account or authenticated page without restrictions.
- Bypassing CAPTCHA, anti-bot challenges, paywalls, account login, access controls or purchase flows.
- Executing arbitrary user-provided JavaScript or accepting arbitrary browser extensions/scripts.
- Scraping private data or circumventing a site's terms, access controls or rate limits.
- Guaranteeing real-time notifications from polling-based sources.
- Offering unlimited hosted monitoring or unlimited third-party notifications for free.
- Building a general-purpose web search engine, price comparison marketplace or browser automation agent.
- Supporting every currency conversion, app marketplace or GitHub event in the first release.

### 1.3 Crawl etiquette and source policy

- Monitor only public pages or resources the user is authorized to access. Do not collect credentials, session cookies or pages behind authentication in the initial product.
- Publish a clear product User-Agent for server-side HTTP checks and document how site operators can identify the crawler.
- Consult a target site's terms and published crawl guidance before enabling an adapter. Apply a conservative robots.txt policy as a crawl signal; robots.txt is not an access-control mechanism and does not grant permission to ignore other restrictions.
- Do not evade rate limits, bot challenges, access controls or anti-automation mechanisms. If blocked, report the source as blocked/unsupported rather than rotating identities or proxies to bypass the restriction.
- Provide per-host request spacing, a global concurrency cap and an option to pause a domain/source.
- Self-hosters remain responsible for selecting lawful targets and configuring the service for their jurisdiction and use case.

### 1.4 Product promises that are safe to make

- “Monitor supported public web pages, app listings and GitHub resources.”
- “Choose the specific page content or metric that matters.”
- “See what changed, when it was observed, and whether an alert was delivered.”
- “Self-host the application and its worker using Docker Compose.”
- “Extend the platform with source adapters and notification providers.”

Avoid promises such as “any website,” “every GitHub update,” “instant alerts,” “unlimited,” or “100% free forever.”

---

## 2. Supported source matrix and realistic limitations

All source integrations must implement a documented adapter contract. A source is not supported merely because a URL can be pasted into a form.

| Source | Initial support | Capture mechanism | Reliable claims / limitations |
|---|---|---|---|
| Public static web page | MVP | HTTP(S) fetch + HTML parser | Works when useful content is present in returned HTML and access is permitted. |
| Public JavaScript-rendered web page | Phase 2 | Isolated Playwright capture worker | May fail on bot checks, login walls, unsupported browser behavior or resource restrictions. |
| Selected DOM element | MVP for static preview; expanded in Phase 2 | User-selected CSS locator + fallback fingerprints | Selector can become stale. Never silently switch to a different element when confidence is low. |
| Screenshot / visual region | Phase 3 | Playwright screenshot + image comparison | Requires stable viewport and masking; visual noise must be configurable. |
| Apple App Store listing | Phase 2 | Apple Search / Lookup API where supported | Catalogue availability and fields vary by country and API response. |
| F-Droid package | Phase 2 | Official F-Droid repository API | API documents scope and usage limitations; archived packages may be excluded. Use it within its documented purpose. |
| Google Play listing | Experimental / adapter-specific | Prefer an official supported source if one becomes available; otherwise a clearly labelled best-effort public listing parser | Android Publisher API is for developers managing their own Play Console applications, not a general public catalogue API. HTML parsing is unofficial and can break. Do not promise robust universal Play Store coverage. |
| GitHub public user profile | MVP / Phase 2 | GitHub REST API | Public fields can be polled; not every profile field has a change feed. |
| GitHub public events | MVP / Phase 2 | Public Events API with ETag support | The endpoint is incomplete and delayed: the public event timeline is limited to recent events (30 days / up to 300 events) and may have delivery latency. It cannot represent every action immediately. |
| GitHub repository releases / metadata | Phase 2 | REST API; webhooks for repositories the user authorizes | User-installed GitHub App webhooks are preferable for repositories the user controls. Permissions must be explicit. |
| Other app stores / package registries | Future adapters | Official APIs or documented public feeds | Each source requires an adapter, compliance review, tests and documented limitations. |

### 2.1 GitHub monitoring semantics

Treat these as separate capabilities:

- **Public profile polling:** compare a documented subset of public profile fields such as display name, bio, company, location, blog URL and public counts, subject to API availability.
- **Public event polling:** detect events the public events API exposes. Do not infer that no event means no activity.
- **Repository monitoring:** monitor selected public repository metadata, tags/releases and selected branches where API permissions permit.
- **GitHub App integration:** for repositories where a user installs the app, receive webhook events and process them using delivery IDs and signature verification. This is more suitable than polling for supported repository events.
- **Private resources:** only support after explicit authorization, least-privilege permissions, secure token storage and an explicit product/security review. They are not in the public MVP.

Clerk GitHub sign-in is not automatically equivalent to the GitHub API permissions WatchWeft needs. Request additional OAuth scopes only when a user connects a GitHub integration and explain each scope. Use Clerk's documented OAuth token retrieval API or a GitHub App installation flow; do not assume that the login token is always present, long-lived or sufficiently scoped.

### 2.2 Application-store integration rules

- Prefer official, documented APIs.
- Store source identifiers (e.g. bundle ID or package name) separately from presentation URLs.
- Keep the country/locale as part of the listing identity when the upstream catalogue varies by region.
- Normalize `version`, `versionCode` (when available), `releaseDate`, `updatedAt`, `releaseNotes`, `rating` and `availability` only when present in the source response.
- Never fabricate an app version, changelog, price or availability value when a field cannot be retrieved.
- Mark HTML parsers as experimental and expose parser health / last successful extraction to users.
- Include fixtures and contract tests for each adapter; do not rely on one live app listing in tests.

---

## 3. User journeys and functional requirements

### 3.1 Onboarding and monitor creation

1. User signs in with Clerk.
2. User chooses a source category: **Website**, **App listing**, or **GitHub**.
3. User enters a URL or source identifier.
4. Server validates and classifies the target. It rejects unsafe URLs before any outbound request.
5. WatchWeft creates a preview or source summary using the selected adapter.
6. For web pages, user chooses either:
   - monitor the full page text,
   - select one element using the visual picker,
   - select multiple elements (later phase), or
   - monitor a screenshot/region (later phase).
7. The UI shows the extracted sample and selector confidence before saving.
8. User configures a rule, interval, notification channels and optional ignore patterns.
9. The first successful check becomes the **baseline**. It does not send a change alert unless the user explicitly requests an initial-state alert.
10. User sees a monitor detail page with current value, last successful check, next scheduled check, history and status.

### 3.2 Visual DOM picker

Requirements:

- Show a clear loading / unsupported / blocked / failed preview state.
- Use an isolated preview document that does not share the parent app's origin or authentication context.
- Hovering an element highlights it and displays a concise element description (tag, selected attributes and text sample).
- Clicking chooses an element; clicking a link must not navigate the frame.
- Provide keyboard navigation and a non-visual selector input fallback for accessibility.
- Generate a primary CSS selector and a set of fallback identity signals.
- Show the extracted value and the selector confidence.
- Allow the user to retest the selector before creating the monitor.
- If selector resolution later becomes ambiguous or empty, pause that monitor or mark it degraded and request user review. Do not silently select a neighboring element.
- Do not load the original external page with the user's normal browser privileges.

### 3.3 Rule builder

A monitor can have multiple rules. Each rule has its own enabled state, configuration, cooldown and notification-channel selection.

Initial rule types:

- `ANY_TEXT_CHANGE`
- `KEYWORD_APPEARS`
- `KEYWORD_DISAPPEARS`
- `NUMBER_BELOW`
- `NUMBER_ABOVE`
- `PRICE_DROP_AMOUNT`
- `PRICE_DROP_PERCENT`
- `STOCK_AVAILABLE` (only when the adapter can classify stock state confidently)
- `VERSION_INCREASE`
- `GITHUB_NEW_RELEASE`
- `GITHUB_REPOSITORY_CREATED`
- `GITHUB_PROFILE_FIELD_CHANGED`

Later rule types:

- `VISUAL_REGION_CHANGED`
- `TEXT_MATCHES_PATTERN` with safe, bounded regex support if justified.

Rule evaluation must be based on state transitions, not merely a condition remaining true on every poll. Example: if the price falls below USD 80, alert when it crosses from USD 83 to USD 79. It should not alert every 15 minutes while the price remains USD 79. Add re-arm and cooldown semantics so a rule can alert again only after the value crosses back over a defined reset boundary or after a deliberately configured repeat policy.

### 3.4 Diff timeline

Every successful capture is associated with a run. A snapshot is stored when it is needed for history, a rule transition, a content change or a configured periodic checkpoint.

The timeline should show:

- observed timestamp in the user's timezone and UTC timestamp for diagnostics,
- before and after content,
- red/green inline or side-by-side text changes,
- numeric value and currency changes when relevant,
- source/adapter used,
- rule(s) that fired,
- notification delivery status,
- capture warnings or degraded status.

Do not label a fetch time as the exact time the upstream site changed. It is the time WatchWeft **observed** the change.

### 3.5 Dashboard and operations UX

Minimum screens:

- Marketing / product overview with demo data.
- Authenticated dashboard showing active monitors, paused monitors, recent changes and errors.
- Create monitor wizard.
- Monitor detail, rules, history and activity timeline.
- Notification channel setup and test delivery.
- Settings: account, retention, export, delete account, time zone and appearance.
- Admin / self-host operations page for service health and queue status (admin only).

Every important interaction needs explicit loading, empty, partial/degraded, success, validation, permission, offline and failure states where applicable. Do not make actions appear successful before the server confirms success. Destructive operations need confirmation and clear consequences. Use accessible labels, keyboard support, responsive layouts and target WCAG 2.2 AA as the design goal.

---

## 4. Recommended technology stack

Use a **TypeScript modular monolith with a separate persistent worker process**. It is simpler to deploy and review than a premature fleet of microservices while still separating web requests from background work.

| Layer | Choice | Reason / boundary |
|---|---|---|
| Web app | Next.js App Router + TypeScript strict mode | Dashboard, marketing pages, server components and thin route handlers. Pin supported versions at implementation time. |
| UI | Tailwind CSS + shadcn/ui + Lucide | Consistent accessible components; no need to invent every primitive. |
| Authentication | Clerk | User already has access to a Clerk student offer through GitHub Student Developer Pack; verify the current offer in the account dashboard. Keep auth code behind a small application interface so a self-hoster can replace it later if needed. |
| Database | PostgreSQL | Durable source of truth for users, monitors, snapshots, runs, rules, job records and deliveries. |
| ORM / migrations | Drizzle ORM | Typed SQL-oriented schema and explicit migrations. |
| Job queue | pg-boss (PostgreSQL-backed) | Avoid making Redis an obligatory service for the first release. Use a persistent worker process. Verify the current pg-boss API and Postgres compatibility when pinning versions. |
| Static HTML fetch | Node.js `undici` + Cheerio | Fast path for pages whose content is present in server-returned HTML. All user-target fetches must use the SSRF-safe transport. |
| JS rendering | Playwright in a separately isolated browser worker/container | Expensive, untrusted execution stays out of the Next.js request process. |
| Schema validation | Zod | Validate HTTP inputs, adapter outputs, environment variables and persisted rule configs. |
| Diffing | `diff` package or a small well-tested text diff module | Render readable text changes; use deterministic normalized content hashes for change detection. |
| Tests | Vitest + Playwright E2E | Unit, integration and browser-level verification. |
| CI | GitHub Actions | Lint, typecheck, tests, dependency audit and build. Not the primary production scheduler. |
| Local environment | Docker Compose | One-command local PostgreSQL and application/worker development. |
| Observability | Structured logs + health endpoints; OpenTelemetry later | Track fetch outcomes, job latency, retries, adapter health and notification failures without logging secrets. |

### 4.1 Why not require Redis / BullMQ at the start?

BullMQ is a valid choice when Redis is already part of the deployment. It is not necessary for this product's first architecture. PostgreSQL already holds the business state, and a PostgreSQL-backed queue avoids an additional required service and another consistency boundary. Redis may be introduced later for distributed rate limiting or caching if load tests show a real need. Do not introduce Redis just because it appears in a popular stack diagram.

### 4.2 Why not use Vercel Hobby as the assumed production host?

Vercel Hobby is restricted to personal, non-commercial usage under its current terms, and short-lived serverless functions are not a natural home for a persistent browser worker. Use Docker-based self-hosting as the reference deployment. A hosted demo may use a suitable provider, but review its current terms, function duration, persistent-process support and quotas before committing to it.

### 4.3 Role of GitHub Actions

GitHub Actions is mandatory for CI. A manually dispatched workflow may also run controlled browser integration tests or an optional development worker against test fixtures. It must **not** be the core scheduler or the default production worker for arbitrary user-supplied URLs. A hosted runner does not provide the same network isolation guarantees as a dedicated capture environment, and schedules can be delayed.

The production Playwright worker should run as a separate container/service with explicit network egress controls. GitHub Actions is the automation platform for building/testing the repository, not a substitute for a persistent worker architecture.

---

## 5. High-level system architecture

```mermaid
flowchart TD
    U[User browser] --> WEB[Next.js web application]
    WEB --> AUTH[Clerk authentication]
    WEB --> DB[(PostgreSQL)]
    WEB --> PREVIEW[Preview / selector service]
    WEB --> QUEUE[PostgreSQL-backed job queue]
    SCHED[Scheduler worker] --> QUEUE
    QUEUE --> FETCH[Capture workers]
    FETCH --> STATIC[Static fetch + Cheerio]
    FETCH --> BROWSER[Isolated Playwright worker]
    FETCH --> ADAPTERS[GitHub / App Store adapters]
    STATIC --> NORMALIZE[Normalize + hash]
    BROWSER --> NORMALIZE
    ADAPTERS --> NORMALIZE
    NORMALIZE --> DB
    NORMALIZE --> RULES[Rule evaluator]
    RULES --> OUTBOX[Transactional notification outbox]
    OUTBOX --> DISPATCH[Notification dispatcher]
    DISPATCH --> CHANNELS[Web Push / Telegram / Discord / Email / Webhook]
    DB --> UI[Dashboard / diff timeline]
```

### 5.1 Runtime components

**Web application**
- Authenticates users.
- Validates and authorizes all requests.
- Owns monitor configuration, preview requests, user settings and read APIs.
- Does not perform long-running scrape or browser jobs inside normal page requests.

**Scheduler / worker**
- Claims due work.
- Applies global and per-domain rate controls.
- Runs the selected adapter.
- Records every attempt and outcome.
- Normalizes captures and evaluates rules.
- Writes snapshots, diff events and notification outbox records transactionally.

**Browser capture worker**
- Runs Playwright in a separate untrusted-workload boundary.
- Has no application database credentials, Clerk secrets or notification secrets.
- Receives only a short-lived job payload and a restricted result-return credential.
- Uses a network egress proxy/firewall that blocks private/internal ranges.

**Notification dispatcher**
- Claims outbox messages.
- Decrypts only the one channel configuration needed for a delivery.
- Performs provider-specific request validation and retry handling.
- Records attempts without exposing secret values.

### 5.2 Core data flow

1. Scheduler selects due monitors and creates an idempotent check job.
2. Worker claims the job and a per-host lease.
3. Adapter captures source data under the relevant network policy.
4. Adapter output is validated against its source schema.
5. Normalizer produces a deterministic normalized capture.
6. Database transaction records the run, optional snapshot, diff event, rule transitions and notification outbox rows.
7. Notification worker attempts delivery and updates the delivery record.
8. Dashboard reads the persisted history; it does not infer status from a client-side timer.

---

## 6. Adapter contract and normalized capture model

### 6.1 Adapter interface (conceptual TypeScript contract)

```ts
export type SourceType =
  | "WEB_STATIC"
  | "WEB_PLAYWRIGHT"
  | "APP_APPLE_STORE"
  | "APP_FDROID"
  | "APP_GOOGLE_PLAY_EXPERIMENTAL"
  | "GITHUB_PROFILE"
  | "GITHUB_REPOSITORY";

export interface CaptureContext {
  monitorId: string;
  target: URL;
  config: unknown; // Parse with the adapter's Zod schema before use.
  previousCursor?: string | null;
  previousEtag?: string | null;
  signal: AbortSignal;
}

export interface NormalizedCapture {
  sourceType: SourceType;
  capturedAt: string; // ISO 8601 UTC
  contentText: string;
  structuredData: Record<string, unknown>;
  numericObservation?: {
    value: string; // Decimal string; avoid floating-point price storage.
    currencyCode?: string;
    semanticType: "price" | "count" | "version" | "other";
  } | null;
  contentHash: string;
  sourceRevision?: string | null; // e.g. ETag or provider cursor
  warnings: string[];
}

export interface TrackerAdapter<TConfig = unknown> {
  readonly sourceType: SourceType;
  validateTarget(input: string): Promise<URL>;
  capture(context: CaptureContext): Promise<NormalizedCapture>;
  validateConfig(config: unknown): TConfig;
}
```

The code agent may refine this contract to account for adapter-specific result types, but must preserve the key principles: validated inputs, cancellation/timeouts, normalized output, source revision support, and explicit warnings. For GitHub adapters, send conditional requests using stored ETags where supported; a 304 can reduce transfer and endpoint-specific primary-rate usage, but always inspect rate-limit headers and obey secondary-rate-limit guidance.

### 6.2 Normalization rules

- Normalize Unicode to NFC.
- Remove zero-width formatting characters only where doing so does not change meaningful content.
- Collapse repeated whitespace and trim surrounding whitespace.
- Preserve meaningful punctuation, symbols and case unless the user configures case-insensitive matching.
- Do not blindly strip all currency symbols or timestamps. Users may care about those values; remove noise only through explicit normalization options.
- Store deterministic canonical JSON for structured data before hashing.
- Use SHA-256 or another well-reviewed cryptographic hash for normalized content identity; do not use the hash as proof of source authenticity.
- Preserve source `ETag`, revision, cursor and observed timestamp where useful.
- Keep the original URL and canonicalized target separately; remove tracking query parameters only when the user explicitly opts in or a safe canonicalization rule is defined.

### 6.3 Numeric and price parsing

Price parsing must not guess currency from a symbol alone. A `$` symbol can represent more than one currency. Prefer explicit ISO currency code, source locale, user-selected currency or structured metadata.

Store money as decimal strings or PostgreSQL `numeric`, plus currency code. Do not use JavaScript `number` / PostgreSQL floating-point values for financial comparisons. Compare prices only when currency codes match. Currency conversion is out of scope until an explicitly selected exchange-rate provider, timestamp and conversion policy exist.

When a selection contains multiple numbers, ask the user which value to track. Do not pick the first number without showing it.

### 6.4 Diff / snapshot strategy

- A first capture becomes a baseline and does not automatically fire change rules.
- Record every attempt in `monitor_runs`, including unchanged results and failures.
- Store snapshots on meaningful content changes, rule transitions, or configured periodic checkpoints. This preserves useful history without blindly writing a full snapshot on every unchanged poll.
- Use immutable snapshot records; corrections should create new records or explicit metadata, not rewrite historical content silently.
- Keep screenshot assets in a storage abstraction (local volume for self-hosting initially; S3-compatible provider later). Database rows store object keys and metadata, not large binary blobs.
- Retention must be configurable. Cleanup jobs must never remove records still referenced by active audit or delivery records.

---

## 7. Rule engine: conditions, transitions and deduplication

The evaluator should be a pure, deterministic module with no network or database access. It receives the previous observation, current observation, rule configuration and persisted rule state, then returns state transitions and events.

### 7.1 Rule examples

| Rule | Configuration | Fire condition | Re-arm behaviour |
|---|---|---|---|
| Text changed | selected text | normalized content hash differs | next distinct change; optional cooldown |
| Keyword appears | keyword + case sensitivity | absent before, present now | re-arm after keyword disappears |
| Keyword disappears | keyword + case sensitivity | present before, absent now | re-arm after keyword returns |
| Number below | threshold + semantic type + currency | crossed from `>= threshold` to `< threshold` | re-arm after value rises above reset threshold |
| Price drop | minimum absolute or percentage drop + currency | current value falls by configured amount/percentage from reference | reference policy configurable (previous value or rolling high) |
| Stock available | adapter availability state | confidently classified unavailable → available | re-arm after unavailable state returns |
| Version increase | comparable version scheme | new version sorts after prior version | next higher version |
| New release | repository + release identity | unseen release ID/tag observed | unique release identifier prevents duplicates |
| Profile field changed | selected field names | selected normalized field value differs | next field transition |

### 7.2 Version comparison

Do not compare version strings lexicographically (`1.10` must not be considered less than `1.9`). Use a documented semantic-version comparator where source versions follow SemVer. For Android `versionCode`, compare integer codes. If a source uses a different format, implement and test a source-specific comparator. Unknown/unparseable versions should result in a warning and no false “increase” event.

### 7.3 Noise reduction and notification control

- User-configurable ignore selectors / ignore patterns.
- Optional whitespace normalization and case-folding per rule.
- Debounce repeated identical events.
- Per-rule cooldown and re-arm state.
- Event idempotency key based on monitor, rule, transition and observed snapshot.
- Never suppress a real change silently: explain when an event was deduplicated or muted in the activity record.
- Do not use arbitrary unrestricted regex without timeouts / safe-regex controls; prefer literal keyword matching initially.

---

## 8. Scheduling, queueing and worker reliability

### 8.1 Job execution model

Use PostgreSQL + pg-boss as the first job queue. Run the worker as a persistent process under Docker Compose / the production deployment.

Minimum job types:

- `monitor.check`
- `monitor.preview`
- `notification.deliver`
- `retention.cleanup`
- `github.webhook.process`
- `clerk.webhook.process`

Every job must have a stable idempotency key. A retry must not create duplicate snapshots, duplicate diff events or duplicate notifications.

### 8.2 Scheduling policy

- Store `check_interval_seconds` or a validated interval enum and `next_check_at` on each monitor.
- Enforce a minimum poll interval for the public hosted instance. Initial default: 30 minutes for general web pages; allow self-hosters to configure a lower limit deliberately.
- Add randomized jitter to due times to avoid synchronized bursts.
- Apply per-domain concurrency and minimum-request-spacing controls across all users of a hosted instance.
- Respect upstream `429` responses and `Retry-After` when present.
- Use capped exponential backoff with jitter for transient network/server errors.
- Distinguish permanent errors (unsupported source, invalid target, access denied, selector missing) from retryable errors.
- Pause after a configurable number of consecutive failures, but preserve the error detail and make resume/retest straightforward.
- Do not retry a `403`, `404`, CAPTCHA or unsupported response indefinitely.

### 8.3 Concurrency and idempotency

- Use database transactions to claim jobs and leases.
- Use `FOR UPDATE SKIP LOCKED` or the queue's documented equivalent for competing workers.
- Do not hold a database transaction open during a network request.
- Maintain a per-host lease/next-allowed-fetch row.
- Store a unique run key such as `(monitor_id, scheduled_for_bucket)` or a dedicated generated run key.
- Insert snapshots, diff events and notification outbox items in a single transaction after capture/evaluation.
- If a worker dies after capture but before commit, allow the job to retry safely.
- If notification delivery succeeds but the worker crashes before recording success, use provider idempotency keys where supported and document that arbitrary webhooks have at-least-once delivery semantics.

### 8.4 Rate-limit dimensions

Rate limit at several levels:

- per user: monitor creation, preview, manual run and channel creation;
- per monitor: manual check frequency and minimum interval;
- per host/domain: shared outbound request spacing and concurrency;
- per provider/API token: upstream quotas and `Retry-After`;
- per notification endpoint: delivery frequency and payload size;
- per IP: unauthenticated preview and login-sensitive endpoints.

A Redis limiter may be added if needed, but database-backed limits are adequate for a small self-hosted MVP. For a public hosted service, use a clearly specified shared rate-limit store.

---

## 9. Security architecture and threat model

Security is a product requirement, not a checklist to add after the scraper works. User-controlled URLs and remote HTML create a high-risk boundary.

### 9.1 Threats to design against

- Server-Side Request Forgery (SSRF) through user target URLs, redirects, browser subrequests and custom webhook destinations.
- DNS rebinding / time-of-check-to-time-of-use (TOCTOU) bypass of simple DNS validation.
- Access to loopback, private network, link-local, cloud metadata, internal control planes or other tenants' infrastructure.
- XSS and hostile markup in previews.
- Clickjacking / parent-frame interaction and message spoofing.
- Credential theft or accidental disclosure in logs, API responses and database backups.
- IDOR / cross-tenant monitor, snapshot and channel access.
- Replay or spoofing of Clerk, GitHub and worker webhooks.
- Denial of service through large responses, decompression bombs, infinite pages, redirect loops, expensive JavaScript or excessive monitor frequency.
- Malicious outbound webhook URLs and DNS changes after registration.
- Supply-chain risk from dependencies and untrusted GitHub Actions workflows.

### 9.2 SSRF protection for all outbound target fetches

Implement one security module and one safe transport path. No adapter may call raw `fetch()` with a user-supplied URL.

Required controls:

1. Allow only `http:` and `https:`. Reject URL credentials (`user:password@host`), unsupported schemes, malformed hosts, embedded control characters and non-approved ports. Default allowed ports: 80 and 443.
2. Canonicalize hostnames (including IDNA) and parse IP literals correctly, including IPv6.
3. Resolve A and AAAA records. Reject if **any** answer is not globally routable / public according to a maintained IP classification library and explicit deny rules.
4. Deny loopback, unspecified, RFC1918 private ranges, link-local, carrier-grade NAT, multicast, reserved, benchmarking, documentation, IPv6 unique-local, IPv6 link-local, IPv6 loopback, IPv4-mapped IPv6 private addresses and cloud metadata/link-local ranges.
5. Simple `dns.lookup()` validation followed by an ordinary fetch is insufficient because DNS can change between validation and connection. The HTTP client must connect to a previously validated address (or use an egress proxy that enforces the same policy) while preserving the original hostname for HTTP `Host`, TLS SNI and certificate validation.
6. Disable automatic redirects. Follow a small bounded number (maximum 3) manually; validate and pin every redirect destination as a fresh URL.
7. Apply connection, headers and total request timeouts. Stream responses and stop after a strict decompressed byte cap (initial maximum 2 MiB for HTML; choose smaller limits for metadata APIs where possible).
8. Restrict HTTP methods to `GET` and `HEAD` for ordinary monitors. Do not forward user credentials or cookies.
9. Validate response MIME type and reject unexpected binary content unless a specific adapter explicitly supports it.
10. Enforce safe DNS and network policy again on retries.
11. Add network-level egress restrictions in production. Application validation is one layer, not the only layer.
12. Log the decision category (e.g. `blocked_private_ip`) but never log sensitive query strings or authorization headers.

Use a maintained IP/CIDR parser rather than hand-written string prefix tests. Unit tests must include IPv4, IPv6, mapped IPv6, unusual numeric IPv4 representations, redirects, DNS rebinding simulations and mixed public/private DNS answers.

### 9.3 SSRF protection for browser rendering

Playwright is an untrusted-workload execution environment, not merely another HTTP client.

- Run it in a separate non-root container or VM with a restrictive seccomp profile.
- Do not mount the Docker socket, host filesystem or application secrets.
- Use a dedicated network namespace / egress proxy that rejects internal, private, link-local and metadata destinations at connection time.
- Deny access to internal application/database/Redis ports and cloud metadata endpoints at the network layer.
- Disable service workers unless a narrowly justified feature requires them.
- Use browser-context routing to block unsupported schemes, downloads, WebSockets unless needed, and disallowed resource types; do not treat routing as the security boundary.
- Disable or tightly restrict file downloads and local file access.
- Set strict per-job time, CPU, memory, process and page limits.
- Close the browser context after every job and clean temporary files.
- Do not inject user or service credentials into the page.
- Return only validated extracted data and bounded artifacts.

If the platform cannot provide the network isolation described above, do not enable arbitrary public Playwright capture on that deployment.

### 9.4 Secure preview and iframe isolation

The preview must be a sanitized representation, not a live mirror with the user's browser privileges.

- Fetch remote HTML server-side through the SSRF-safe transport.
- Sanitize HTML with a maintained sanitizer and an explicit allowlist.
- Remove scripts, iframes, objects, embeds, applets, forms, meta refresh, inline event handlers, dangerous URL schemes, SVG script surfaces and active content.
- Remove or rewrite remote stylesheets, CSS `@import`, CSS `url()` resources and external fonts/images unless served through a controlled resource proxy. A safe first release may omit images and use a text-focused preview.
- Do not rely on HTML sanitization alone; apply a restrictive Content Security Policy to the preview origin/document.
- Render in an iframe with `sandbox="allow-scripts"` and **without** `allow-same-origin`. Do not add `allow-top-navigation`, `allow-forms`, `allow-popups` or similar capabilities.
- Prefer serving preview content from a separate origin with no application cookies. Never depend only on a same-origin path as the isolation boundary.
- The injected selector script should be the only script allowed to execute.
- The parent must validate `event.source === iframe.contentWindow`, a random per-preview nonce, message schema, allowed message type and maximum message size. Opaque sandbox origins may report `origin: "null"`; do not treat `origin` alone as proof of trust.
- Do not accept a selector or data payload from any other frame/window.
- Do not send Clerk tokens, session details or application secrets to the iframe.

### 9.5 Resilient selector design

Persist more than a raw CSS selector:

```ts
interface SelectorIdentity {
  primarySelector: string;
  fallbackSelectors: string[];
  tagName: string;
  stableAttributes: Record<string, string>;
  parentFingerprint?: string;
  textFingerprint?: string;
  savedTextSample?: string;
  confidenceAtCreation: number;
  selectorVersion: number;
}
```

Selector generation priority:

1. unique stable ID;
2. stable `data-testid`, `data-qa`, `data-test` or similarly explicit attributes;
3. stable semantic attributes (`itemprop`, `aria-label`, role) where appropriate;
4. stable semantic classes (filter generated CSS-in-JS hashes and likely utility classes);
5. a short ancestor-qualified selector;
6. structural path only as a final fallback.

On later captures, test uniqueness and compare tag/attribute/text fingerprints. If more than one candidate matches, or the confidence falls below a configured threshold, mark the monitor `SELECTOR_REVIEW_REQUIRED`. Never silently choose the first match.

### 9.6 Custom webhook destination security

Webhook URLs are outbound network targets and are an SSRF vector.

- Require HTTPS by default.
- Validate and pin DNS destinations at delivery time, not only when the endpoint is saved.
- Reject private/internal/link-local/metadata destinations and disallowed ports.
- Do not follow redirects by default. If redirects are ever supported, revalidate every hop.
- Set request timeout and response byte caps.
- Sign each request with HMAC-SHA256 over a documented canonical payload including timestamp and event ID.
- Include an event ID and timestamp so receivers can implement replay protection.
- Store only encrypted endpoint secrets.
- Add endpoint-specific rate limits and test-delivery controls.

### 9.7 Secret encryption and key rotation

- Encrypt Telegram bot tokens, Discord webhook URLs, generic webhook signing secrets, OAuth credentials and other channel secrets at rest using AES-256-GCM or a vetted envelope-encryption provider.
- Use a unique random 96-bit IV per encryption operation and store the authentication tag.
- Store a `key_version`; support controlled key rotation.
- Keep the master key in deployment secrets, never in the repository or database.
- Do not return decrypted values to the client after creation. Show a masked value and a rotate/revoke action.
- Never log secrets, authorization headers, cookies, webhook paths containing tokens or full environment values.
- Backups must be protected and the key backup/recovery procedure documented separately.

### 9.8 Authentication, tenant isolation and webhook verification

- Clerk handles user sign-in and session management.
- Use Clerk middleware for route protection, but still authorize each server action / route handler independently.
- Derive the acting user ID from the authenticated server session; never trust a `userId` supplied by a client request body.
- Every monitor/rule/snapshot/channel query must be scoped by the authenticated owner ID in the SQL query itself.
- Avoid “fetch by ID, then check ownership later” patterns.
- Test IDOR for every resource family.
- Clerk webhooks must verify Svix signatures and timestamps, persist provider event IDs in a unique inbox table and process events idempotently.
- GitHub webhooks must verify `X-Hub-Signature-256`, validate event type and repository installation, and de-duplicate `X-GitHub-Delivery` IDs.
- Internal worker endpoints must use short-lived signed requests or rotating credentials, timestamp freshness windows, constant-time signature comparison and bounded payload sizes.
- Do not use an unsigned secret query parameter as worker authentication.
- Apply CSRF/origin protections to state-changing cookie-authenticated endpoints and strict CORS defaults.

### 9.9 Abuse prevention and platform quotas

- Cap monitors per user on the public instance (initial default: 15 active monitors, configurable).
- Cap manual checks, previews, monitor creation and channel testing.
- Apply minimum intervals and global per-host request spacing.
- Enforce body-size and content-length limits before parsing JSON.
- Limit selector count, rule count, text size, regex complexity and notification payload size.
- Add account deletion, data export and retention controls.
- Keep public demo endpoints read-only and independent of live third-party polling.

### 9.10 Security assurance checklist

- Threat model reviewed before enabling public hosted URL capture.
- SSRF tests cover DNS rebinding and every redirect hop.
- Browser container validated from an adversarial network test suite.
- Preview XSS / CSP / postMessage tests pass.
- IDOR tests pass for each owner-scoped route.
- Webhook signature, replay and idempotency tests pass.
- Secret scanning and dependency scanning enabled in CI.
- Security contact and vulnerability disclosure instructions included in `SECURITY.md`.

---

## 10. Notification architecture

Notifications should use a **transactional outbox**. A diff event and its intended notification records are written in the same database transaction. A separate dispatcher sends them and records delivery attempts.

### 10.1 Channels and realistic cost model

| Channel | MVP status | Cost / requirements |
|---|---|---|
| In-app notification center | Required | No external provider cost; stored in PostgreSQL. |
| Web Push | Phase 2 | VAPID + service worker; requires browser permission and HTTPS in normal deployment. Free protocol, but delivery is not guaranteed while browser/device is unavailable. |
| Telegram | Phase 2 | Telegram Bot API; user must initiate/configure the bot/chat; respect provider limits. User supplies or self-hosts bot credentials if necessary. |
| Discord webhook | Phase 2 | Free to use within Discord's own rules/rate limits; users create their own webhook. Encrypt the URL. |
| Generic webhook | Phase 2 | No platform vendor charge, but user owns the receiver and its availability. Must apply SSRF controls and request signing. |
| Email provider | Optional | Provider free tiers can change and are capped. Resend has advertised 3,000 emails/month and 100/day in its current pricing; this is not unlimited and may change. Support SMTP or other provider adapters for self-hosters. |

Do not present notification channels as unlimited. Show provider errors, quotas and delivery states clearly. Allow self-hosters to configure their own credentials/providers.

### 10.2 Delivery states

Suggested states:

- `PENDING`
- `IN_PROGRESS`
- `SENT`
- `RETRY_SCHEDULED`
- `FAILED_PERMANENT`
- `SUPPRESSED_DUPLICATE`

Store `attempt_count`, `next_attempt_at`, `last_attempt_at`, provider message ID and a sanitized error category. Do not set a `sent_at` timestamp until delivery actually succeeds.

### 10.3 Payload design

Every notification includes:

- stable event ID,
- monitor name and source label,
- observed timestamp,
- concise change summary,
- before/after value when appropriate,
- deep link to the authenticated event page (not a secret-bearing URL),
- optional signed webhook metadata.

Do not send full page HTML or sensitive extracted content by default.

---

## 11. Data model (logical schema)

The schema below describes responsibility and relationships. The implementation agent must translate it into Drizzle tables, enums, constraints, indexes and migrations. Keep rule configuration source-validated with Zod; do not treat arbitrary JSON as trusted.

| Table | Key fields | Purpose |
|---|---|---|
| `app_users` | `id` (Clerk subject), `email` nullable, `display_name`, timestamps, deletion state | Local application user projection. Store only required profile data. |
| `monitors` | `id`, `owner_id`, `name`, `source_type`, `target_url`, `canonical_target`, `adapter_config`, `selector_identity`, `status`, `interval_seconds`, `next_check_at`, `last_checked_at`, failure state | User-owned monitoring target and schedule. |
| `monitor_rules` | `id`, `monitor_id`, `owner_id`, `rule_type`, `config`, `enabled`, `state`, `cooldown_until`, `last_transition_key` | Multiple independent rules per monitor. |
| `monitor_runs` | `id`, `monitor_id`, `scheduled_key`, `started_at`, `finished_at`, `status`, `adapter`, `duration_ms`, `http_status`, `error_code`, `warning_codes` | Every attempt, including failures and unchanged captures. Unique idempotency key. |
| `snapshots` | `id`, `monitor_id`, `run_id`, `captured_at`, `content_text`, `structured_data`, `numeric_value` decimal/numeric, `currency_code`, `content_hash`, `source_revision`, `asset_key` | Immutable captured state. |
| `diff_events` | `id`, `monitor_id`, `previous_snapshot_id`, `current_snapshot_id`, `summary`, `diff_payload`, `event_key`, `created_at` | A normalized detected change. Unique event key prevents duplicate event creation. |
| `notification_channels` | `id`, `owner_id`, `type`, `label`, encrypted config, `key_version`, verification state | User-configured destinations. Never store plaintext tokens/webhook URLs. |
| `notification_outbox` | `id`, `diff_event_id`, `rule_id`, `channel_id`, `dedupe_key`, `state`, `next_attempt_at` | Transactional intent to send a notification. Unique dedupe key. |
| `notification_deliveries` | `id`, `outbox_id`, `attempt_count`, `status`, `provider_message_id`, `last_error_code`, `last_attempt_at`, `sent_at` nullable | Attempt history and actual delivery outcome. |
| `webhook_inbox` | `id`, `provider`, `provider_event_id`, payload hash, signature status, processing status, received time | Verified, idempotent inbound webhook processing. Unique `(provider, provider_event_id)`. |
| `host_policies` / `host_leases` | normalized host key, next permitted request, lease expiration, current in-flight count | Cross-monitor host throttling and lease coordination. |
| `audit_log` | actor, action, resource, sanitized metadata, timestamp | Security-relevant actions such as channel change, monitor deletion and key rotation. |
| `pgboss` internal tables | managed by queue library | Durable background jobs. Do not manually alter library-owned schema. |

### 11.1 Required indexes / constraints

- `monitors(owner_id, status)`.
- Partial due-work index on `monitors(next_check_at)` for enabled statuses.
- `monitor_rules(monitor_id, enabled)`.
- `monitor_runs(monitor_id, started_at DESC)` and unique scheduled/idempotency key.
- `snapshots(monitor_id, captured_at DESC)`.
- `diff_events(monitor_id, created_at DESC)` and unique `event_key`.
- `notification_channels(owner_id, type)`.
- Unique `notification_outbox(dedupe_key)`.
- `notification_deliveries(outbox_id, attempt_count)`.
- Unique `webhook_inbox(provider, provider_event_id)`.
- Foreign keys with deliberate delete behavior; preserve audit/delivery evidence where legally and operationally appropriate.

Do not put `sent_at DEFAULT now()` on pending notification rows. Use nullable `sent_at` set only after a confirmed successful send.

### 11.2 Retention and privacy

- Make snapshot and screenshot retention configurable by the self-hoster.
- Provide a default bounded retention window for a public hosted deployment.
- Store the minimum user data required for account linkage and notifications.
- Provide user export and deletion flows.
- On account deletion, revoke/delete credentials, stop monitors, remove user content according to the documented retention policy and retain only legally required security records where justified.
- Ensure screenshots and page text are treated as potentially sensitive even if the page was public.

---

## 12. API and service boundaries

Keep route handlers thin. Business logic belongs in application services; adapters, rule evaluation and security transport belong in dedicated modules.

Suggested HTTP boundaries (exact route names may be adjusted without changing behavior):

| Method / route | Purpose | Authorization |
|---|---|---|
| `POST /api/monitors` | Create a validated monitor and baseline job | Authenticated owner; rate-limited |
| `GET /api/monitors` | List current user's monitors | Authenticated owner |
| `GET /api/monitors/:id` | Monitor detail | Owner-scoped query |
| `PATCH /api/monitors/:id` | Update settings/status | Owner-scoped query + Zod |
| `DELETE /api/monitors/:id` | Delete monitor | Owner-scoped query + confirmation/CSRF policy |
| `POST /api/previews` | Fetch sanitized preview / source metadata | Authenticated + strict SSRF controls + rate limit |
| `POST /api/monitors/:id/check` | Request manual check | Owner-scoped + rate-limited |
| `GET /api/monitors/:id/history` | Runs, snapshots and diffs | Owner-scoped pagination |
| `POST /api/channels` | Create encrypted notification channel | Owner-scoped + validation |
| `POST /api/channels/:id/test` | Test channel delivery | Owner-scoped + rate-limited |
| `DELETE /api/channels/:id` | Revoke destination | Owner-scoped |
| `POST /api/webhooks/clerk` | Clerk user lifecycle events | Svix verified; inbox idempotency |
| `POST /api/webhooks/github` | GitHub App webhook events | HMAC verified; delivery ID idempotency |
| `POST /api/internal/worker/results` | Receive capture result | Signed worker request; short TTL |
| `GET /api/health/live` | Process liveness | Minimal public health response |
| `GET /api/health/ready` | Dependency readiness | Restricted detail; do not expose secrets |

All request bodies, query params and route params must be validated. All list/detail endpoints must paginate with bounded page sizes. Avoid returning internal error stack traces, database IDs of unrelated tenants or decrypted credentials.

---

## 13. Repository layout

Use a small monorepo layout without over-splitting modules:

```text
watchweft/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml
│   │   ├── codeql.yml
│   │   └── browser-tests.yml
│   ├── dependabot.yml
│   └── ISSUE_TEMPLATE/
├── apps/
│   ├── web/                         # Next.js App Router app
│   └── worker/                      # Persistent scheduler / job worker
├── packages/
│   ├── core/                        # Types, normalization, diff and rule engine
│   ├── adapters/                    # Web, app-store and GitHub adapters
│   ├── db/                          # Drizzle schema, migrations and repositories
│   ├── security/                    # SSRF transport, crypto, signatures, policies
│   └── notifications/               # Outbox and provider adapters
├── browser-worker/
│   ├── Dockerfile
│   ├── src/
│   └── seccomp/                     # Reviewed restrictive profile; no unsafe default
├── docs/
│   ├── ADRs/
│   ├── THREAT_MODEL.md
│   ├── OPERATIONS.md
│   └── SOURCE_SUPPORT.md
├── scripts/
│   ├── seed-demo.ts
│   └── verify-env.ts
├── docker-compose.yml
├── .env.example
├── AGENTS.md
├── WATCHWEFT_BLUEPRINT.md
├── README.md
├── SECURITY.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── LICENSE
├── package.json
├── pnpm-workspace.yaml
└── pnpm-lock.yaml
```

The directory names are a target, not a reason to create empty packages on day one. Start with only the packages required by Milestone 1 and split modules when the boundary is real.

**License recommendation:** use Apache License 2.0 for the public repository if the owner wants an explicit patent grant alongside permissive reuse. MIT is also reasonable for a smaller, simpler license. Choose one before the first public release, include the complete upstream license text and add SPDX identifiers to source files; do not publish with an empty or ambiguous `LICENSE`.

---

## 14. Environment variables and configuration policy

`.env.example` must contain names and safe placeholders only. Do not commit real credentials.

| Variable | Required | Purpose |
|---|---:|---|
| `NODE_ENV` | Yes | Runtime mode |
| `APP_BASE_URL` | Yes | Canonical application URL |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `CLERK_PUBLISHABLE_KEY` | Yes for Clerk deployment | Clerk public key |
| `CLERK_SECRET_KEY` | Yes for Clerk deployment | Clerk server secret |
| `CLERK_WEBHOOK_SECRET` | Yes when Clerk webhook enabled | Svix webhook verification |
| `ENCRYPTION_MASTER_KEY` | Yes | Base64-encoded 32-byte master key (validate exact length at startup) |
| `WORKER_SIGNING_SECRET` | Yes in distributed worker deployment | HMAC/signature authentication for worker communication |
| `GITHUB_APP_ID` | Optional | GitHub App integration |
| `GITHUB_APP_PRIVATE_KEY` | Optional | GitHub App private key; secret manager only |
| `GITHUB_WEBHOOK_SECRET` | Optional | GitHub webhook signature verification |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Optional | OAuth integration if separate from Clerk connection flow |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Optional | Web Push |
| `TELEGRAM_BOT_TOKEN` | Optional | Only if operator-managed Telegram bot mode is offered |
| `RESEND_API_KEY` | Optional | Optional email provider |
| `EMAIL_FROM` | Optional | Verified sender identity |
| `CAPTURE_EGRESS_PROXY_URL` | Required for public arbitrary Playwright capture | Network enforcement point for browser worker |
| `MAX_ACTIVE_MONITORS_PER_USER` | Yes, defaulted | Public/self-hosted quota |
| `MIN_MONITOR_INTERVAL_SECONDS` | Yes, defaulted | Polling floor |
| `MAX_RESPONSE_BYTES` | Yes, defaulted | Fetch body cap |
| `MAX_CAPTURE_DURATION_MS` | Yes, defaulted | Capture timeout |
| `SNAPSHOT_RETENTION_DAYS` | Yes, defaulted | Retention policy |

Validate all environment variables at process startup with Zod. Fail fast with variable names and expected shape, but never print secret values.

---

## 15. Testing and quality gates

A test suite is part of each milestone, not a final cleanup task.

### 15.1 Unit tests

- URL canonicalization and SSRF IP classification (IPv4, IPv6, mapped IPv6, reserved and unusual forms).
- DNS rebinding / mixed DNS response / redirect-to-private-host behavior.
- Safe HTTP transport timeouts, body-size enforcement and MIME rejection.
- Preview sanitizer: script/event handler/SVG/URL/CSS/resource removal.
- Iframe message origin/source/nonce/schema validation.
- Selector generation uniqueness, fallback ordering and ambiguity rejection.
- Text normalization and deterministic hashing.
- Currency parsing, decimal comparisons and unknown-currency handling.
- Semantic-version and source-specific version comparison.
- Rule crossing, re-arm, cooldown and duplicate-event semantics.
- AES-GCM encryption/decryption, authentication-tag tampering and key-version handling.
- HMAC signature verification, timestamp freshness and replay rejection.
- Notification provider payload formatting and retry classification.

### 15.2 Integration tests

- PostgreSQL migrations from a clean database.
- Two workers competing for due jobs do not create duplicate check runs.
- Per-host throttling works across multiple monitors and users.
- Transactional outbox records are created atomically with diff events.
- Worker crash/retry does not duplicate snapshots or alert events.
- Tenant isolation: user A cannot read/update/delete user B's monitors, snapshots, channels or deliveries.
- Clerk/GitHub webhook duplicate delivery is idempotent.
- Notification retry and permanent-failure state transitions work.
- Account deletion removes or anonymizes the required dependent data.

### 15.3 End-to-end tests

1. Sign in using test auth configuration.
2. Create a static fixture monitor.
3. Preview target and select an element.
4. Save monitor and verify baseline creates no alert.
5. Change the fixture content and run a check.
6. Verify a diff event appears with before/after values.
7. Verify a configured keyword / number transition fires once.
8. Verify remaining below threshold does not send repeated alerts.
9. Verify channel delivery success and failure states.
10. Verify selector removal produces `SELECTOR_REVIEW_REQUIRED` rather than selecting the wrong node.

### 15.4 Adversarial tests

- Public URL redirects to `127.0.0.1`, `::1`, private IPv4, IPv6 ULA or metadata IP.
- DNS answer changes between validation and connection.
- HTML includes malicious scripts, event handlers, SVG payloads, CSS `@import`, external tracking resources or top-navigation attempts.
- Parent receives a forged `postMessage` from another window.
- Webhook target resolves to a private address at delivery time.
- Huge compressed bodies, slow headers, redirect loops, malformed HTML and expensive JavaScript.
- Malicious GitHub webhook payloads and duplicate delivery IDs.

### 15.5 CI gates

Every pull request must pass:

- formatting check,
- ESLint,
- TypeScript typecheck,
- unit tests,
- relevant integration tests,
- production build,
- dependency audit / secret scan where configured.

Do not weaken a failing security test merely to make CI green. Explain any justified skip in the pull request.

---

## 16. Seeded demo and portfolio presentation

The first-run experience should show value immediately without issuing uncontrolled requests to third-party websites.

- Include a demo account or public read-only demo mode.
- Seed **fixture-based** monitors and historical sample events for:
  1. a static sample product page with a price change,
  2. a sample app listing with a version increase,
  3. a sample GitHub repository release timeline.
- Use locally stored fixtures / stable test endpoints for the public demo. Do not promise that third-party sites will remain online or permit automated polling.
- Label demo data clearly as illustrative or fixture-generated; never present fabricated changes as live measurements.
- Add screenshots or a short demo video to the README only after the UI is real.
- Show architecture diagrams, security design, supported sources, local self-hosting steps and test status in the repository.

### Resume bullet — only after the relevant features actually ship

> Built WatchWeft, an open-source, self-hostable monitoring platform with a sandboxed DOM selector, SSRF-hardened capture pipeline, PostgreSQL-backed background workers, normalized change/rule engine and multi-channel notification outbox across supported web, app-catalogue and GitHub sources.

Do not claim all source types, security controls or notification channels are implemented until they are tested and released.

---

## 17. Deployment and cost model

### 17.1 Reference self-hosted deployment

Docker Compose should launch:

- `web` — Next.js application,
- `worker` — scheduler and queue worker,
- `postgres` — PostgreSQL with persistent volume,
- `browser-worker` — optional isolated Playwright capture worker,
- `egress-proxy` — optional/required policy-enforcement service for arbitrary browser targets.

The `browser-worker` must not share application secrets or unrestricted internal network access. The `egress-proxy` must be configured and tested as part of enabling public JS capture.

### 17.2 What “free” means

- **Local self-hosting:** the source code and software may be free; the operator still supplies hardware, network, electricity, storage and maintenance.
- **Self-hosted on a free cloud VM:** depends on provider eligibility, quotas and policy; not a permanent guarantee.
- **Public hosted service:** compute, database, outbound bandwidth, browser execution, monitoring and notification delivery consume resources. Free tiers are capped and can change.
- **Clerk student offer:** useful while eligible, but it can expire or change. Do not make core architecture dependent on student pricing.
- **Email:** provider tiers have monthly/daily limits. Provide configurable SMTP/provider adapters.

Never market the platform as “100% free forever.” The correct promise is **open-source and self-hostable, with no mandatory paid vendor for local operation**.

### 17.3 Production deployment gates

Do not deploy public arbitrary URL capture until:

- SSRF-safe transport is implemented and tested,
- browser network isolation exists,
- rate-limit and abuse controls are active,
- secrets are encrypted and rotation documented,
- tenant isolation tests pass,
- the public demo is separated from live user jobs,
- operational alerting and backup/restore are tested.

---

## 18. Delivery roadmap and definition of done

Build in phases. Do not ask an AI coding agent to generate the entire product in one shot.

### Milestone 0 — Repository and engineering baseline

**Deliver:** repository, pnpm workspace, Next.js app, worker package skeleton, Docker Compose PostgreSQL, CI, formatting/lint/typecheck/test scripts, `.env.example`, `README.md`, `AGENTS.md`, `WATCHWEFT_BLUEPRINT.md`, `SECURITY.md` skeleton and initial threat model.

**Done when:** clean clone can install, start Postgres, run migrations, boot web app, run worker health check and pass CI.

### Milestone 1 — Identity, database and ownership

**Deliver:** Clerk integration, user projection/webhook inbox, Drizzle schema, migrations, owner-scoped repositories/services, monitor CRUD, basic dashboard.

**Done when:** auth works in dev; verified Clerk webhook is idempotent; tenant isolation tests cover every resource; account deletion policy is implemented or explicitly staged.

### Milestone 2 — Security core and static website adapter

**Deliver:** SSRF-safe transport, response/time limits, static HTML extraction, sanitizer, normalization, snapshots and run logs.

**Done when:** all SSRF adversarial tests pass; no user-target fetch uses raw fetch; static fixture capture works end-to-end.

### Milestone 3 — Rules, diffs and monitor history

**Deliver:** rule schema/state machine, text diff renderer, keyword/number rules, dedupe, first-baseline behavior and monitor detail timeline.

**Done when:** threshold crossing fires once; cooldown/re-arm works; history is accurate; tests cover all rule semantics.

### Milestone 4 — Queue, scheduler and operational reliability

**Deliver:** pg-boss worker, due scheduler, per-host leases, jitter, backoff, retry policy, manual run endpoint and worker health.

**Done when:** concurrent worker tests pass; retries do not duplicate events; rate controls work across monitors.

### Milestone 5 — Visual selector and isolated Playwright capture

**Deliver:** static preview picker, selector identity/fallbacks, selector confidence and review state; Playwright worker container and restricted egress integration.

**Done when:** selector creation works; stale/ambiguous selector is detected; adversarial browser/egress tests pass. If egress isolation is unavailable, JS capture remains disabled.

### Milestone 6 — Notifications

**Deliver:** transactional outbox, in-app notifications, Web Push, Telegram, Discord, generic webhooks and optional email adapter.

**Done when:** delivery attempts are visible, retry is idempotent where possible, webhook SSRF tests pass, secrets never return in API responses.

### Milestone 7 — GitHub and app-store adapters

**Deliver:** GitHub public profile/repository/release adapters; optional GitHub App webhook integration; Apple App Store and F-Droid adapters; clearly labelled experimental Google Play adapter only if it passes compliance and reliability review.

**Done when:** adapters have recorded fixtures, contract tests, explicit quotas and support documentation. No UI promises events the API cannot provide.

### Milestone 8 — Visual history, documentation and release hardening

**Deliver:** screenshot comparison/masking, seeded demo data, data export/deletion, operational dashboards, backup/restore instructions, README diagrams, deployment guide and release checklist.

**Done when:** fresh self-hosted install works from documented instructions; demo data is labelled; security checklist is signed off; versioned release is reproducible.

---

## 19. Decisions that must not be silently changed

1. PostgreSQL is the source of truth.
2. The worker is a persistent process separate from Next.js request handling.
3. PostgreSQL-backed jobs are the first queue; Redis is optional, not a mandatory MVP dependency.
4. GitHub Actions is CI / controlled automation, not the primary production scheduler.
5. No arbitrary outbound request bypasses the safe transport.
6. DNS validation must be enforced at connection time or through a trusted egress proxy; preflight DNS lookup alone is insufficient.
7. Playwright is isolated from app secrets, database and internal networks.
8. Preview HTML is sanitized, isolated and resource-restricted.
9. Every resource query is tenant-scoped in SQL.
10. First capture is a baseline and does not fire change notifications by default.
11. Rule evaluation is transition-based with deduplication, cooldown and re-arm.
12. Notifications use an outbox and visible delivery states.
13. User-supplied webhook destinations receive SSRF protections too.
14. Unsupported sources and failed selectors are visible errors, not silent fallbacks.
15. No “any app / every GitHub update / instant / unlimited / forever free” claims.
16. Every feature is marked as implemented only after tests and documentation exist.

Any proposed exception requires an Architecture Decision Record (ADR) explaining the reason, alternatives, security impact, cost impact and migration plan.

---

## 20. External facts and references checked for this proposal

These sources were reviewed on **26 November 2026**. Pricing and provider documentation can change; verify again before deployment and before quoting limits in the README.

### Naming and existing products

- [DiffWatch — diff.watch](https://diff.watch/) — an existing product in the website-change monitoring category with overlapping feature concepts.
- [changedetection.io GitHub repository](https://github.com/dgtlmoon/changedetection.io) — established open-source website-change monitoring project; relevant competitive baseline.
- [PagePulse search](https://www.google.com/search?q=PagePulse+website+change+monitor) — evidence that the original name is already used in adjacent product contexts; this is a search entry point, not legal clearance.

### Authentication

- [Clerk pricing](https://clerk.com/pricing) — current plan limits and pricing; the free Hobby plan's retained-user limits differ from the old 10,000-MAU statement in the earlier draft.
- [Clerk GitHub Student Developer Pack](https://clerk.com/github-student-developer-pack) — student offer and eligibility details; benefits are conditional and time-limited. Confirm the offer is active in the user's Clerk dashboard, keep the linked GitHub account connected as required, and do not design the product around student pricing continuing after graduation.
- [Clerk social connections documentation](https://clerk.com/docs/nextjs/guides/configure/auth-strategies/social-connections/overview) — OAuth provider and scope configuration; login consent is not automatically sufficient for all GitHub API operations.

### Hosting and job providers

- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby) and [Vercel Terms](https://vercel.com/legal/terms) — Hobby use restrictions and platform limits; do not assume it is appropriate for a commercial hosted service or persistent worker.
- [Upstash QStash pricing](https://upstash.com/pricing/qstash) — free message limits and retry accounting; QStash is optional, not required by this architecture.
- [Upstash Redis pricing](https://upstash.com/pricing/redis) — current Redis free-tier quotas; Redis remains optional.
- [Resend pricing](https://resend.com/pricing/) — advertised free email quota and daily cap; not unlimited.
- [Neon free plan information](https://neon.com/blog/how-to-make-the-most-of-neons-free-plan) — current quota details; verify the dashboard and current plan terms before deployment.
- [GitHub Actions billing documentation](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions) — hosted-runner billing and included usage. Do not infer reliable scheduled execution from a free-minute allowance.

### Source APIs

- [GitHub REST API — Events](https://docs.github.com/en/rest/activity/events) — event endpoint behavior, time window and result limits.
- [GitHub REST API — rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) — primary/secondary rate limits and response guidance.
- [GitHub REST API best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api) — conditional requests, webhooks and efficient polling.
- [Android Publisher API](https://developers.google.com/android-publisher/api-ref/rest) — designed for developers to manage their Play Console apps; not a general public Play Store catalogue API.
- [F-Droid API documentation](https://f-droid.org/docs/All_our_APIs/) — package API scope and usage limitations.
- [Apple iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/index.html) — Search/Lookup API for public catalogue data.

### Security and browser isolation

- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) — SSRF validation and DNS rebinding considerations.
- [OWASP Webhook Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html) — webhook signatures, replay protection and callback destination risks.
- [Playwright Docker documentation](https://playwright.dev/docs/docker) — container considerations for visiting untrusted websites.
- [Playwright network routing documentation](https://playwright.dev/docs/network) — request routing capabilities; routing is not a substitute for network-level isolation.

---

## 21. Final implementation direction

Build the product as a secure, self-hostable **multi-source monitoring platform**, not as a huge scraping experiment. The first release should prove this complete vertical slice:

1. Authenticate a user.
2. Create a monitor for a controlled static HTML fixture.
3. Sanitize and preview the page.
4. Select one DOM element.
5. Capture and store a baseline.
6. Detect a simulated change.
7. Evaluate a threshold or keyword transition.
8. Display a readable diff and event timeline.
9. Create an in-app notification and track its state.
10. Run the whole stack locally with documented Docker commands and automated tests.

Only after that vertical slice is robust should the agent add Playwright capture, external notification providers, GitHub and app-store adapters. This order reduces the chance of ending up with many impressive-looking screens and no trustworthy monitoring engine.
