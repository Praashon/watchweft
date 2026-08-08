# WatchWeft Operations Runbook

## Deployment Architecture

WatchWeft runs cleanly using Docker Compose (`docker-compose.yml`) across three profiles:

- **Default (`postgres`)**: PostgreSQL 17 with named persistent volume `watchweft_pgdata`.
- **Application (`--profile app`)**: Adds `web` (`@watchweft/web`, port `3000`) and `worker` (`@watchweft/worker`, health port `4010`), sharing `watchweft_artifacts` mounted at `/data/artifacts` (`ARTIFACTS_DIR=/data/artifacts`).
- **Isolated Playwright (`--profile browser`)**: Adds `egress-proxy` (`3128`) and `browser-worker` (`4020`) on internal bridge network `browser-isolated` with `seccomp/chromium-seccomp.json` and `no-new-privileges:true`.

Start full stack:

```bash
docker compose --profile app up -d --build
```

Include isolated Playwright rendering:

```bash
docker compose --profile app --profile browser up -d --build
```

## Required Secrets and Environment Keys

Configure secrets via deployment secret management (never commit `.env`):

- `DATABASE_URL`: PostgreSQL connection string (`postgresql://...`)
- `APP_BASE_URL`: External origin URL used for CSRF origin validation and links
- `ENCRYPTION_MASTER_KEY`: Base64-encoded 32-byte key (`openssl rand -base64 32`), paired with `ENCRYPTION_KEY_VERSION` and optional `ENCRYPTION_PREVIOUS_KEYS` JSON map for zero-downtime key rotation
- `WORKER_SIGNING_SECRET`: Minimum 16-byte secret (32+ bytes recommended) shared strictly between `web`/`worker` and `browser-worker`
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`: Authentication keys
- Optional delivery channels: `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` + `VAPID_SUBJECT`, `RESEND_API_KEY` + `EMAIL_FROM`, or `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`, `TELEGRAM_BOT_TOKEN`, `GITHUB_WEBHOOK_SECRET`

## Encryption Key Rotation

`packages/security/src/crypto/secrets.ts` supports multi-version AES-256-GCM keyrings (`keyVersion`):

1. Generate a new 32-byte base64 key.
2. Deploy with the previous key retained in the keyring and the new key active (`v2`), so existing channel secrets decrypt transparently.
3. Re-encrypt channel rows under the active key version or prompt users to rotate credentials, then remove the retired key version once all records carry `key_version = 'v2'`.

## PostgreSQL Backup and Restore

Create a logical compressed backup from the running PostgreSQL service:

```bash
docker exec watchweft-postgres pg_dump -U watchweft -d watchweft -Fc > watchweft_backup.dump
```

Also back up the persistent artifact volume (`watchweft_artifacts` / `ARTIFACTS_DIR`) alongside database dumps if Playwright PNG screenshots are enabled.

Restore into a clean target database:

```bash
cat watchweft_backup.dump | docker exec -i watchweft-postgres pg_restore -U watchweft -d watchweft --clean --if-exists
pnpm db:migrate
```

## Retention Cleanup Behavior

The worker schedules periodic retention cleanup honoring `SNAPSHOT_RETENTION_DAYS` (default `90`). `cleanupExpiredHistory` deletes expired snapshots and unlinked runs older than the retention cutoff while always preserving:

1. Each monitor's initial baseline snapshot (`is_baseline = true`).
2. Each monitor's most recent snapshot.
3. Any snapshot referenced by a recorded `diff_events` row (`previous_snapshot_id` or `current_snapshot_id`).

## Worker Sizing and Host Pacing

- PostgreSQL `host_policies` and `host_leases` coordinate spacing (`HOST_MIN_SPACING_MS`) and max concurrent connections (`HOST_MAX_CONCURRENT`) per upstream domain across all tenants.
- Competing worker instances safely claim due monitors via PostgreSQL row locks (`FOR UPDATE SKIP LOCKED`) and execute jobs via `pg-boss`.
- `WORKER_CONCURRENCY` controls per-worker simultaneous jobs; keep database connection pool limits comfortably above `WORKER_CONCURRENCY * replicas`.

## Isolated Egress Proxy Requirements for Playwright

Never grant `browser-worker` direct access to `app-internal` or host Docker sockets. Keep `browser-isolated` marked `internal: true` so Chromium can reach public sites only through `egress-proxy`, preventing access to PostgreSQL, Redis, cloud metadata endpoints (`169.254.169.254`), and RFC 1918 subnets.
