// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  acquireHostLease,
  claimDueMonitors,
  cleanupExpiredHistory,
  computeRetryBackoffSeconds,
  createDb,
  createDbPool,
  createMonitorForOwner,
  ensureActiveUserProjection,
  getOperationalStats,
  loadRootEnv,
  recordCaptureFailureForOwner,
  recordCaptureSuccessForOwner,
  releaseHostLease,
  upsertHostPolicy,
} from "../index.js";
import { monitors } from "../schema/monitors.js";
import { eq } from "drizzle-orm";

loadRootEnv();

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function withDatabaseName(connectionString: string, databaseName: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

const migrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../drizzle",
);

async function runMigrationsRaw(pool: ReturnType<typeof createDbPool>): Promise<void> {
  const sqlFiles = fs
    .readdirSync(migrationsFolder)
    .filter((file) => file.endsWith(".sql"))
    .sort();

  for (const file of sqlFiles) {
    const rawSql = fs.readFileSync(path.join(migrationsFolder, file), "utf8");
    const statements = rawSql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      await pool.query(stmt);
    }
  }
}

describe("Milestone 4 PostgreSQL integration suite", () => {
  it("runs clean migrations, deduplicates concurrent scheduler claims, enforces cross-tenant host leases, and preserves diff-linked snapshots", async () => {
    const baseUrl = process.env.DATABASE_URL;
    if (!baseUrl) {
      throw new Error("DATABASE_URL is required for PostgreSQL integration tests");
    }

    const tempDbName = `watchweft_m4_${crypto.randomBytes(4).toString("hex")}`;
    const adminPool = createDbPool(baseUrl);
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(tempDbName)}`);

    const testPool = createDbPool(withDatabaseName(baseUrl, tempDbName));
    try {
      await runMigrationsRaw(testPool);
      const db = createDb(testPool);

      const userA = `user_m4_a_${crypto.randomBytes(4).toString("hex")}`;
      const userB = `user_m4_b_${crypto.randomBytes(4).toString("hex")}`;
      await ensureActiveUserProjection(db, {
        id: userA,
        email: "a@example.invalid",
        displayName: "User A",
      });
      await ensureActiveUserProjection(db, {
        id: userB,
        email: "b@example.invalid",
        displayName: "User B",
      });

      const monA = await createMonitorForOwner(db, {
        ownerId: userA,
        name: "Monitor A",
        sourceType: "WEB_STATIC",
        targetUrl: "https://shared-host.example/item-a",
        canonicalTarget: "https://shared-host.example/item-a",
        intervalSeconds: 1800,
        maxActiveMonitors: 15,
      });

      const monB = await createMonitorForOwner(db, {
        ownerId: userB,
        name: "Monitor B",
        sourceType: "WEB_STATIC",
        targetUrl: "https://shared-host.example/item-b",
        canonicalTarget: "https://shared-host.example/item-b",
        intervalSeconds: 1800,
        maxActiveMonitors: 15,
      });

      const pastTime = new Date(Date.now() - 60000);
      await db.update(monitors).set({ nextCheckAt: pastTime }).where(eq(monitors.id, monA.id));
      await db.update(monitors).set({ nextCheckAt: pastTime }).where(eq(monitors.id, monB.id));

      // Two competing schedulers run in parallel; each monitor must be claimed at most once.
      const [claim1, claim2] = await Promise.all([
        claimDueMonitors(db, { limit: 10, maxJitterMs: 0 }),
        claimDueMonitors(db, { limit: 10, maxJitterMs: 0 }),
      ]);

      const totalClaimedIds = [...claim1, ...claim2].map((item) => item.monitorId);
      expect(totalClaimedIds.length).toBe(2);
      expect(new Set(totalClaimedIds).size).toBe(2);

      // Cross-tenant host lease enforcement on shared-host.example.
      await upsertHostPolicy(db, {
        host: "shared-host.example",
        minSpacingMs: 5000,
        maxConcurrent: 1,
        paused: false,
      });

      const t0 = new Date("2026-11-26T10:00:00.000Z");
      const lease1 = await acquireHostLease(db, { host: "shared-host.example", now: t0 });
      expect(lease1.acquired).toBe(true);

      const lease2WhileActive = await acquireHostLease(db, {
        host: "shared-host.example",
        now: new Date(t0.getTime() + 1000),
      });
      expect(lease2WhileActive.acquired).toBe(false);

      await releaseHostLease(db, {
        host: "shared-host.example",
        now: new Date(t0.getTime() + 1000),
        retryAfterSeconds: 30,
      });

      const leaseDuringRetryAfter = await acquireHostLease(db, {
        host: "shared-host.example",
        now: new Date(t0.getTime() + 10000),
      });
      expect(leaseDuringRetryAfter.acquired).toBe(false);

      const leaseAfterCooldown = await acquireHostLease(db, {
        host: "shared-host.example",
        now: new Date(t0.getTime() + 35000),
      });
      expect(leaseAfterCooldown.acquired).toBe(true);
      await releaseHostLease(db, {
        host: "shared-host.example",
        now: new Date(t0.getTime() + 36000),
      });

      // Idempotent retry / crash recovery on same scheduledKey.
      const runKey = `sched:${monA.id}:test-bucket`;
      const baseTime = new Date("2026-11-26T01:00:00.000Z");
      const firstAttempt = await recordCaptureSuccessForOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        scheduledKey: runKey,
        adapter: "WEB_STATIC",
        startedAt: baseTime,
        finishedAt: new Date(baseTime.getTime() + 200),
        httpStatus: 200,
        capture: {
          capturedAt: baseTime,
          contentText: "Old baseline price USD 100.00",
          structuredData: { httpStatus: 200 },
          contentHash: "hash-m4-1",
          sourceRevision: '"etag-1"',
          warnings: [],
        },
      });
      expect(firstAttempt?.duplicate).toBe(false);

      const retriedAttempt = await recordCaptureSuccessForOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        scheduledKey: runKey,
        adapter: "WEB_STATIC",
        startedAt: baseTime,
        finishedAt: new Date(baseTime.getTime() + 200),
        httpStatus: 200,
        capture: {
          capturedAt: baseTime,
          contentText: "Old baseline price USD 100.00",
          structuredData: { httpStatus: 200 },
          contentHash: "hash-m4-1",
          sourceRevision: '"etag-1"',
          warnings: [],
        },
      });
      expect(retriedAttempt?.duplicate).toBe(true);

      // Simulate retryable failure honoring Retry-After.
      const failTime = new Date("2026-11-26T02:00:00.000Z");
      const failedRun = await recordCaptureFailureForOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        scheduledKey: `sched:${monA.id}:retry-1`,
        adapter: "WEB_STATIC",
        startedAt: failTime,
        finishedAt: failTime,
        httpStatus: 429,
        errorCode: "RATE_LIMITED",
        retryable: true,
        retryAfterSeconds: 600,
      });
      expect(failedRun?.monitorStatus).toBe("DEGRADED");

      // Second snapshot creating diff_events link; old snapshots linked by diffs must survive retention cleanup.
      const oldChangeTime = new Date("2026-01-01T00:00:00.000Z");
      const changed = await recordCaptureSuccessForOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        scheduledKey: `sched:${monA.id}:change-1`,
        adapter: "WEB_STATIC",
        startedAt: oldChangeTime,
        finishedAt: oldChangeTime,
        httpStatus: 200,
        capture: {
          capturedAt: oldChangeTime,
          contentText: "New price USD 80.00",
          structuredData: { httpStatus: 200 },
          contentHash: "hash-m4-2",
          warnings: [],
        },
      });
      expect(changed?.diffEvent).not.toBeNull();

      const cleanup = await cleanupExpiredHistory(db, {
        now: new Date("2026-11-26T00:00:00.000Z"),
        retentionDays: 30,
      });
      // Diff-linked snapshot + baseline must remain untouched.
      expect(cleanup.deletedSnapshots).toBe(0);

      // Backoff computation checks.
      expect(
        computeRetryBackoffSeconds({
          consecutiveFailures: 1,
          retryAfterSeconds: 300,
          jitterRatio: 0,
        }),
      ).toBe(300);

      const stats = await getOperationalStats(db);
      expect(stats.monitorsByStatus.ACTIVE).toBe(2);
    } finally {
      await testPool.end();
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [tempDbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(tempDbName)}`);
      await adminPool.end();
    }
  });
});
