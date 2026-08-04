# Security Policy

## Reporting a Vulnerability

Please report security issues privately by opening a private security advisory in the repository host or contacting the project maintainer directly before any public disclosure.

Include:

- Affected package, route, or container image
- Steps to reproduce with a controlled test case
- Impact assessment and any suggested fix

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.

## Implemented Security Controls

1. **SSRF Protection (`packages/security/src/ssrf/`)**
   - Every user-controlled fetch and outbound notification webhook routes through `safeFetch` / `safePostJson`.
   - Rejects non-HTTP(S) schemes, URL credentials, private IPv4/IPv6/mapped-IPv6 ranges, loopback, link-local, metadata, CGNAT, documentation, and multicast addresses.
   - Pins resolved public IP addresses at connection time against DNS rebinding and disables automatic redirects so every hop is re-validated.
   - Enforces request timeouts, response size limits, decompression caps, and MIME allowlists.

2. **Preview Iframe Isolation (`packages/security/src/sanitizer/`, `packages/security/src/preview/`)**
   - HTML previews are sanitized via an allowlist sanitizer before rendering, stripping scripts, forms, meta-refresh, inline event handlers, active embeds, and unsafe SVG/CSS constructs.
   - Previews render inside `<iframe sandbox="allow-scripts">` without `allow-same-origin`, top navigation, or popups.
   - Parent window `postMessage` handlers validate `event.source`, message byte limits, schema structure, and a per-preview random cryptographic nonce using constant-time comparison.

3. **Playwright Container Isolation (`browser-worker/`)**
   - Headless Chromium runs in a non-root container (`pwuser`) with custom Chromium seccomp policy (`seccomp/chromium-seccomp.json`) and `no-new-privileges:true`.
   - Placed on an internal Docker network (`browser-isolated`) with outbound HTTP/HTTPS routed solely through `egress-proxy`.
   - Zero database credentials, encryption master keys, Clerk keys, or notification tokens are passed to `browser-worker`.
   - Without isolation configured, `WebPlaywrightAdapter` fails closed with `BROWSER_ISOLATION_UNAVAILABLE`.

4. **Authentication & Tenant Isolation (`packages/db/`, `apps/web/`)**
   - Authenticated user identity is derived strictly from the verified server-side session (`requireSessionActor`), never from request bodies or query strings.
   - All monitor, rule, snapshot, diff, notification, and artifact queries enforce `owner_id = actor.userId` directly in SQL `WHERE` clauses.
   - Saved screenshot artifacts are stored by content SHA-256 (`^[a-f0-9]{64}\.png$`), verified by PNG magic bytes, checked against path traversal, and served only via owner-scoped API routes with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.

5. **Encryption at Rest & Signed Webhooks (`packages/security/src/crypto/`)**
   - Notification channel credentials and webhook secrets are encrypted with AES-256-GCM, per-record random 96-bit IVs, AAD binding, and versioned keyring support for zero-downtime key rotation.
   - Account data exports (`/api/account/export`) and UI responses expose masked previews only and never return encrypted ciphertext or raw keys.
   - Clerk webhooks verify Svix signatures; GitHub webhooks verify `X-Hub-Signature-256`; internal worker callbacks verify HMAC timestamped signatures via constant-time comparison.

## Deployment Security Requirements

- Never reuse placeholder `ENCRYPTION_MASTER_KEY` or `WORKER_SIGNING_SECRET` values in production. Generate strong 32-byte random keys in deployment secrets.
- Always terminate TLS at a trusted reverse proxy in front of `apps/web`.
- Run CI secret scanning and dependency review alongside periodic rotation of `ENCRYPTION_MASTER_KEY`.
- If running `browser-worker` in production, preserve network isolation so `browser-worker` cannot reach `postgres`, internal cloud metadata IPs (`169.254.169.254`), or application secrets.
