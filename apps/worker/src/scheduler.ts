// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { claimDueMonitors, cleanupExpiredHistory, type WatchWeftDb } from "@watchweft/db";
import type { PgBoss } from "pg-boss";
import type { WorkerEnv } from "./env.js";
import type { Logger } from "./logger.js";
import { QUEUE_NAMES, type MonitorCheckJobPayload } from "./queues.js";

export interface SchedulerDeps {
  db: WatchWeftDb;
  boss: PgBoss;
  env: WorkerEnv;
  logger: Logger;
}

export async function enqueueDueMonitors(deps: SchedulerDeps): Promise<number> {
  const claimed = await claimDueMonitors(deps.db, {
    limit: 50,
    maxJitterMs: 10000,
  });

  let enqueuedCount = 0;
  for (const item of claimed) {
    const payload: MonitorCheckJobPayload = {
      monitorId: item.monitorId,
      ownerId: item.ownerId,
      scheduledKey: item.scheduledKey,
      canonicalTarget: item.canonicalTarget,
      sourceType: item.sourceType,
      trigger: "scheduled",
      correlationId: crypto.randomUUID(),
    };

    const jobId = await deps.boss.send(QUEUE_NAMES.MONITOR_CHECK, payload, {
      singletonKey: item.scheduledKey,
      singletonSeconds: 60,
    });
    if (jobId) {
      enqueuedCount += 1;
    }
  }

  if (enqueuedCount > 0) {
    deps.logger.info("Scheduled due monitors", { enqueuedCount });
  }

  return enqueuedCount;
}

export async function runRetentionCleanupPass(
  db: WatchWeftDb,
  env: WorkerEnv,
  logger: Logger,
): Promise<void> {
  const result = await cleanupExpiredHistory(db, {
    retentionDays: env.SNAPSHOT_RETENTION_DAYS,
  });
  if (result.deletedSnapshots > 0 || result.deletedRuns > 0) {
    logger.info("Completed retention cleanup pass", {
      deletedSnapshots: result.deletedSnapshots,
      deletedRuns: result.deletedRuns,
      retentionDays: env.SNAPSHOT_RETENTION_DAYS,
    });
  }
}

export function startSchedulerLoop(deps: SchedulerDeps): { stop: () => void } {
  let stopped = false;
  let runningTick = false;
  let lastCleanupAtMs = 0;

  const tick = async () => {
    if (stopped || runningTick) {
      return;
    }
    runningTick = true;
    try {
      await enqueueDueMonitors(deps);

      const nowMs = Date.now();
      if (nowMs - lastCleanupAtMs >= 6 * 3600 * 1000) {
        lastCleanupAtMs = nowMs;
        await deps.boss.send(
          QUEUE_NAMES.RETENTION_CLEANUP,
          { requestedAt: new Date(nowMs).toISOString() },
          { singletonKey: `retention:${Math.floor(nowMs / (6 * 3600 * 1000))}` },
        );
      }
    } catch (error: unknown) {
      deps.logger.error("Scheduler poll failed", {
        errorName: error instanceof Error ? error.name : "SchedulerError",
        errorMessage: error instanceof Error ? error.message : "Unknown scheduler error",
      });
    } finally {
      runningTick = false;
    }
  };

  void tick();
  const intervalHandle = setInterval(() => {
    void tick();
  }, deps.env.SCHEDULER_POLL_INTERVAL_MS);

  return {
    stop: () => {
      stopped = true;
      clearInterval(intervalHandle);
    },
  };
}
