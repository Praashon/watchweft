// SPDX-License-Identifier: Apache-2.0
import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import type { MonitorStatus, RunStatus, SourceType } from "../schema/enums.js";
import { hostLeases, hostPolicies } from "../schema/host-leases.js";
import { monitorRuns } from "../schema/monitor-runs.js";
import { monitors } from "../schema/monitors.js";

export interface RetryBackoffInput {
  consecutiveFailures: number;
  retryAfterSeconds?: number | null;
  jitterRatio?: number;
}

export function computeRetryBackoffSeconds(input: RetryBackoffInput): number {
  const failures = Math.max(0, Math.floor(input.consecutiveFailures));
  const exponentialBase = Math.min(3600, 30 * 2 ** Math.min(failures, 7));
  const upstreamMinimum =
    input.retryAfterSeconds !== null && input.retryAfterSeconds !== undefined
      ? Math.max(0, Math.floor(input.retryAfterSeconds))
      : 0;
  const baseSeconds = Math.max(exponentialBase, upstreamMinimum);
  const rawRatio = input.jitterRatio ?? Math.random();
  const clampedRatio = Number.isFinite(rawRatio) ? Math.min(1, Math.max(0, rawRatio)) : 0;
  const jitterSeconds = Math.floor(baseSeconds * 0.15 * clampedRatio);
  return Math.min(86400, Math.max(1, Math.round(baseSeconds + jitterSeconds)));
}

export interface ClaimedDueMonitor {
  monitorId: string;
  ownerId: string;
  scheduledKey: string;
  canonicalTarget: string;
  sourceType: SourceType;
}

export async function claimDueMonitors(
  db: WatchWeftDb,
  options: {
    now?: Date;
    limit?: number;
    maxJitterMs?: number;
    jitterRatio?: number;
  } = {},
): Promise<ClaimedDueMonitor[]> {
  const now = options.now ?? new Date();
  const limit = Math.min(200, Math.max(1, options.limit ?? 25));
  const maxJitterMs = Math.max(0, Math.min(60000, options.maxJitterMs ?? 10000));

  return db.transaction(async (tx) => {
    const dueRows = await tx
      .select({
        id: monitors.id,
        ownerId: monitors.ownerId,
        canonicalTarget: monitors.canonicalTarget,
        sourceType: monitors.sourceType,
        intervalSeconds: monitors.intervalSeconds,
        nextCheckAt: monitors.nextCheckAt,
      })
      .from(monitors)
      .where(
        and(
          inArray(monitors.status, ["ACTIVE", "DEGRADED"]),
          sql`(${monitors.nextCheckAt} IS NULL OR ${monitors.nextCheckAt} <= ${now})`,
        ),
      )
      .orderBy(sql`COALESCE(${monitors.nextCheckAt}, ${monitors.createdAt}) ASC`, monitors.id)
      .limit(limit)
      .for("update", { skipLocked: true });

    const claimed: ClaimedDueMonitor[] = [];

    for (const row of dueRows) {
      const ratio = options.jitterRatio ?? Math.random();
      const clampedRatio = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
      const jitterMs = Math.floor(maxJitterMs * clampedRatio);
      const nextWindowAt = new Date(now.getTime() + row.intervalSeconds * 1000 + jitterMs);

      await tx
        .update(monitors)
        .set({
          nextCheckAt: nextWindowAt,
          updatedAt: now,
        })
        .where(eq(monitors.id, row.id));

      const bucketSuffix = row.nextCheckAt ? row.nextCheckAt.toISOString() : "initial";
      claimed.push({
        monitorId: row.id,
        ownerId: row.ownerId,
        scheduledKey: `sched:${row.id}:${bucketSuffix}`,
        canonicalTarget: row.canonicalTarget,
        sourceType: row.sourceType,
      });
    }

    return claimed;
  });
}

export type AcquireHostLeaseResult =
  | {
      acquired: true;
      host: string;
      minSpacingMs: number;
      maxConcurrent: number;
    }
  | {
      acquired: false;
      host: string;
      reason: "HOST_PAUSED" | "HOST_THROTTLED";
      retryAfterMs: number;
      pauseReason: string | null;
    };

export async function acquireHostLease(
  db: WatchWeftDb,
  options: {
    host: string;
    now?: Date;
    leaseTtlMs?: number;
    defaultMinSpacingMs?: number;
    defaultMaxConcurrent?: number;
  },
): Promise<AcquireHostLeaseResult> {
  const normalizedHost = options.host.trim().toLowerCase();
  const now = options.now ?? new Date();
  const leaseTtlMs = Math.max(5000, options.leaseTtlMs ?? 60000);
  const fallbackMinSpacingMs = Math.max(250, options.defaultMinSpacingMs ?? 2000);
  const fallbackMaxConcurrent = Math.max(1, options.defaultMaxConcurrent ?? 2);

  return db.transaction(async (tx) => {
    const policyRows = await tx
      .select()
      .from(hostPolicies)
      .where(eq(hostPolicies.host, normalizedHost))
      .limit(1);

    const policy = policyRows[0];
    if (policy?.paused) {
      return {
        acquired: false,
        host: normalizedHost,
        reason: "HOST_PAUSED",
        retryAfterMs: 60000,
        pauseReason: policy.pauseReason,
      };
    }

    const minSpacingMs = policy ? policy.minSpacingMs : fallbackMinSpacingMs;
    const maxConcurrent = policy ? policy.maxConcurrent : fallbackMaxConcurrent;

    await tx
      .insert(hostLeases)
      .values({
        host: normalizedHost,
        inFlightCount: 0,
        nextAllowedAt: now,
        leaseExpiresAt: null,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: hostLeases.host });

    const leaseRows = await tx
      .select()
      .from(hostLeases)
      .where(eq(hostLeases.host, normalizedHost))
      .for("update")
      .limit(1);

    const lease = leaseRows[0];
    if (!lease) {
      throw new Error(`Failed to lock host lease row for ${normalizedHost}`);
    }

    // Reclaim expired leases if a worker crashed before releasing its slot.
    const effectiveInFlight =
      lease.leaseExpiresAt !== null && lease.leaseExpiresAt <= now ? 0 : lease.inFlightCount;

    if (lease.nextAllowedAt > now) {
      return {
        acquired: false,
        host: normalizedHost,
        reason: "HOST_THROTTLED",
        retryAfterMs: Math.max(250, lease.nextAllowedAt.getTime() - now.getTime()),
        pauseReason: null,
      };
    }

    if (effectiveInFlight >= maxConcurrent) {
      return {
        acquired: false,
        host: normalizedHost,
        reason: "HOST_THROTTLED",
        retryAfterMs: minSpacingMs,
        pauseReason: null,
      };
    }

    await tx
      .update(hostLeases)
      .set({
        inFlightCount: effectiveInFlight + 1,
        nextAllowedAt: new Date(now.getTime() + minSpacingMs),
        leaseExpiresAt: new Date(now.getTime() + leaseTtlMs),
        updatedAt: now,
      })
      .where(eq(hostLeases.host, normalizedHost));

    return {
      acquired: true,
      host: normalizedHost,
      minSpacingMs,
      maxConcurrent,
    };
  });
}

export async function releaseHostLease(
  db: WatchWeftDb,
  options: {
    host: string;
    now?: Date;
    retryAfterSeconds?: number | null;
  },
): Promise<void> {
  const normalizedHost = options.host.trim().toLowerCase();
  const now = options.now ?? new Date();
  const retryAfterSeconds =
    options.retryAfterSeconds !== null && options.retryAfterSeconds !== undefined
      ? Math.max(0, Math.min(86400, options.retryAfterSeconds))
      : 0;

  await db.transaction(async (tx) => {
    const leaseRows = await tx
      .select()
      .from(hostLeases)
      .where(eq(hostLeases.host, normalizedHost))
      .for("update")
      .limit(1);

    const lease = leaseRows[0];
    if (!lease) {
      return;
    }

    const nextInFlight = Math.max(0, lease.inFlightCount - 1);
    const nextRetryAt =
      retryAfterSeconds > 0
        ? new Date(
            Math.max(lease.nextAllowedAt.getTime(), now.getTime() + retryAfterSeconds * 1000),
          )
        : lease.nextAllowedAt;

    await tx
      .update(hostLeases)
      .set({
        inFlightCount: nextInFlight,
        nextAllowedAt: nextRetryAt,
        leaseExpiresAt: nextInFlight === 0 ? null : lease.leaseExpiresAt,
        updatedAt: now,
      })
      .where(eq(hostLeases.host, normalizedHost));
  });
}

export async function upsertHostPolicy(
  db: WatchWeftDb,
  input: {
    host: string;
    minSpacingMs?: number;
    maxConcurrent?: number;
    paused?: boolean;
    pauseReason?: string | null;
  },
): Promise<void> {
  const normalizedHost = input.host.trim().toLowerCase();
  const now = new Date();
  await db
    .insert(hostPolicies)
    .values({
      host: normalizedHost,
      minSpacingMs: input.minSpacingMs ?? 2000,
      maxConcurrent: input.maxConcurrent ?? 2,
      paused: input.paused ?? false,
      pauseReason: input.pauseReason ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: hostPolicies.host,
      set: {
        ...(input.minSpacingMs !== undefined ? { minSpacingMs: input.minSpacingMs } : {}),
        ...(input.maxConcurrent !== undefined ? { maxConcurrent: input.maxConcurrent } : {}),
        ...(input.paused !== undefined ? { paused: input.paused } : {}),
        ...(input.pauseReason !== undefined ? { pauseReason: input.pauseReason } : {}),
        updatedAt: now,
      },
    });
}

export interface RetentionCleanupResult {
  deletedSnapshots: number;
  deletedRuns: number;
}

export async function cleanupExpiredHistory(
  db: WatchWeftDb,
  options: { now?: Date; retentionDays: number },
): Promise<RetentionCleanupResult> {
  const now = options.now ?? new Date();
  const retentionDays = Math.max(1, options.retentionDays);
  const cutoff = new Date(now.getTime() - retentionDays * 86400 * 1000);

  return db.transaction(async (tx) => {
    // Preserve baseline snapshots, latest snapshot per monitor, and any snapshot referenced by diff_events.
    const deletedSnapshotResult = await tx.execute<{ id: string }>(sql`
      DELETE FROM snapshots s
      WHERE s.captured_at < ${cutoff}
        AND s.is_baseline = false
        AND s.id NOT IN (
          SELECT DISTINCT ON (monitor_id) id
          FROM snapshots
          ORDER BY monitor_id, captured_at DESC, id DESC
        )
        AND NOT EXISTS (
          SELECT 1
          FROM diff_events d
          WHERE d.previous_snapshot_id = s.id OR d.current_snapshot_id = s.id
        )
      RETURNING s.id
    `);

    const deletedRunResult = await tx.execute<{ id: string }>(sql`
      DELETE FROM monitor_runs r
      WHERE r.started_at < ${cutoff}
        AND NOT EXISTS (
          SELECT 1
          FROM snapshots s
          WHERE s.run_id = r.id
        )
      RETURNING r.id
    `);

    return {
      deletedSnapshots: deletedSnapshotResult.rows.length,
      deletedRuns: deletedRunResult.rows.length,
    };
  });
}

export interface OperationalStats {
  monitorsByStatus: Record<MonitorStatus, number>;
  runsLast24hByStatus: Record<RunStatus, number>;
  activeHostLeases: number;
  pausedHosts: number;
  queueJobsByState: Record<string, number>;
}

export async function getOperationalStats(
  db: WatchWeftDb,
  now: Date = new Date(),
): Promise<OperationalStats> {
  const since = new Date(now.getTime() - 86400 * 1000);

  const [monitorRows, runRows, leaseRows, pausedRows] = await Promise.all([
    db
      .select({
        status: monitors.status,
        count: sql<number>`count(*)::int`,
      })
      .from(monitors)
      .groupBy(monitors.status),
    db
      .select({
        status: monitorRuns.status,
        count: sql<number>`count(*)::int`,
      })
      .from(monitorRuns)
      .where(sql`${monitorRuns.startedAt} >= ${since}`)
      .groupBy(monitorRuns.status),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(hostLeases)
      .where(
        and(
          sql`${hostLeases.inFlightCount} > 0`,
          isNotNull(hostLeases.leaseExpiresAt),
          lte(sql`${now}`, hostLeases.leaseExpiresAt),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(hostPolicies)
      .where(eq(hostPolicies.paused, true)),
  ]);

  const monitorsByStatus: Record<MonitorStatus, number> = {
    ACTIVE: 0,
    PAUSED: 0,
    DEGRADED: 0,
    SELECTOR_REVIEW_REQUIRED: 0,
    ERROR: 0,
  };
  for (const row of monitorRows) {
    monitorsByStatus[row.status] = Number(row.count);
  }

  const runsLast24hByStatus: Record<RunStatus, number> = {
    SUCCEEDED_BASELINE: 0,
    SUCCEEDED_UNCHANGED: 0,
    SUCCEEDED_CHANGED: 0,
    FAILED_RETRYABLE: 0,
    FAILED_PERMANENT: 0,
    BLOCKED: 0,
    SELECTOR_REVIEW_REQUIRED: 0,
  };
  for (const row of runRows) {
    runsLast24hByStatus[row.status] = Number(row.count);
  }

  const queueJobsByState: Record<string, number> = {};
  try {
    const queueRows = await db.execute<{ state: string; count: number }>(sql`
      SELECT state::text AS state, count(*)::int AS count
      FROM pgboss.job
      GROUP BY state
    `);
    for (const row of queueRows.rows) {
      queueJobsByState[row.state] = Number(row.count);
    }
  } catch {
    // Queue schema may not be initialized before worker startup.
  }

  return {
    monitorsByStatus,
    runsLast24hByStatus,
    activeHostLeases: Number(leaseRows[0]?.count ?? 0),
    pausedHosts: Number(pausedRows[0]?.count ?? 0),
    queueJobsByState,
  };
}
