// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { CaptureFailureError } from "@watchweft/adapters";
import { computeCaptureContentHash } from "@watchweft/core";
import {
  createDb,
  createDbPool,
  createMonitorForOwner,
  ensureActiveUserProjection,
  listMonitorHistoryForOwner,
  loadRootEnv,
  upsertHostPolicy,
} from "@watchweft/db";
import { parseWorkerEnv } from "../env.js";
import { executeMonitorCheck } from "../executor.js";
import { createWorkerLogger } from "../logger.js";
import { createAndStartBoss, QUEUE_NAMES } from "../queues.js";

loadRootEnv();

describe("worker monitor check executor and pg-boss queue", () => {
  it("drops invalid payloads cleanly without crashing", async () => {
    const logger = createWorkerLogger(() => {});
    const env = parseWorkerEnv({
      DATABASE_URL: "postgresql://watchweft:watchweft_dev_password@127.0.0.1:5432/watchweft",
    });
    const result = await executeMonitorCheck(
      {
        db: {} as ReturnType<typeof createDb>,
        env,
        logger,
        rescheduleJob: vi.fn(),
      },
      { invalid: true },
    );

    expect(result.status).toBe("invalid_payload");
  });

  it("reschedules when host is throttled, honors Retry-After on 429, and delivers end-to-end via pg-boss", async () => {
    const baseUrl = process.env.DATABASE_URL;
    if (!baseUrl) {
      throw new Error("DATABASE_URL is required for worker integration tests");
    }

    const logger = createWorkerLogger(() => {});
    const env = parseWorkerEnv({
      DATABASE_URL: baseUrl,
      HOST_MIN_SPACING_MS: "250",
      HOST_MAX_CONCURRENT: "2",
    });

    const pool = createDbPool(baseUrl);
    const db = createDb(pool);
    const boss = await createAndStartBoss(baseUrl, logger);

    const userId = `user_w4_${crypto.randomBytes(4).toString("hex")}`;
    const hostName = `worker-test-${crypto.randomBytes(3).toString("hex")}.example`;

    try {
      await ensureActiveUserProjection(db, {
        id: userId,
        email: "worker-test@example.invalid",
        displayName: "Worker Test",
      });

      const monitor = await createMonitorForOwner(db, {
        ownerId: userId,
        name: "Worker Executor Test Monitor",
        sourceType: "WEB_STATIC",
        targetUrl: `https://${hostName}/page`,
        canonicalTarget: `https://${hostName}/page`,
        intervalSeconds: 1800,
        maxActiveMonitors: 15,
      });

      // Pause host policy first -> executor must defer via rescheduleJob cleanly.
      await upsertHostPolicy(db, {
        host: hostName,
        minSpacingMs: 500,
        maxConcurrent: 1,
        paused: true,
        pauseReason: "Operator paused for test",
      });

      const rescheduleSpy = vi.fn().mockResolvedValue(undefined);
      const throttledResult = await executeMonitorCheck(
        { db, env, logger, rescheduleJob: rescheduleSpy },
        {
          monitorId: monitor.id,
          ownerId: userId,
          scheduledKey: `sched:${monitor.id}:paused`,
          canonicalTarget: monitor.canonicalTarget,
          sourceType: "WEB_STATIC",
          trigger: "scheduled",
        },
      );
      expect(throttledResult.status).toBe("throttled");
      expect(rescheduleSpy).toHaveBeenCalledTimes(1);

      // Unpause host and simulate 429 with Retry-After, then successful capture.
      await upsertHostPolicy(db, {
        host: hostName,
        minSpacingMs: 250,
        maxConcurrent: 2,
        paused: false,
      });

      const rateLimitResult = await executeMonitorCheck(
        {
          db,
          env,
          logger,
          rescheduleJob: rescheduleSpy,
          runAdapter: async () => {
            throw new CaptureFailureError({
              code: "RATE_LIMITED",
              message: "Too many requests",
              retryable: true,
              httpStatus: 429,
              retryAfterSeconds: 45,
            });
          },
        },
        {
          monitorId: monitor.id,
          ownerId: userId,
          scheduledKey: `sched:${monitor.id}:429`,
          canonicalTarget: monitor.canonicalTarget,
          sourceType: "WEB_STATIC",
          trigger: "scheduled",
        },
      );
      expect(rateLimitResult).toMatchObject({
        status: "failed_recorded",
        errorCode: "RATE_LIMITED",
        monitorStatus: "DEGRADED",
      });

      // Enqueue through real pg-boss and verify singletonKey deduplication returns null on duplicate send.
      const schedKey = `sched:${monitor.id}:boss-1`;
      const jobPayload = {
        monitorId: monitor.id,
        ownerId: userId,
        scheduledKey: schedKey,
        canonicalTarget: monitor.canonicalTarget,
        sourceType: "WEB_STATIC",
        trigger: "scheduled" as const,
      };
      const firstId = await boss.send(QUEUE_NAMES.MONITOR_CHECK, jobPayload, {
        singletonKey: schedKey,
        singletonSeconds: 60,
      });
      const dupId = await boss.send(QUEUE_NAMES.MONITOR_CHECK, jobPayload, {
        singletonKey: schedKey,
        singletonSeconds: 60,
      });
      expect(firstId).toBeTruthy();
      expect(dupId).toBeNull();

      // Verify immediate retry against the same host is throttled by the 45s Retry-After lease.
      const blockedByRetryAfter = await executeMonitorCheck(
        { db, env, logger, rescheduleJob: rescheduleSpy },
        {
          monitorId: monitor.id,
          ownerId: userId,
          scheduledKey: `sched:${monitor.id}:after-429`,
          canonicalTarget: monitor.canonicalTarget,
          sourceType: "WEB_STATIC",
          trigger: "scheduled",
        },
      );
      expect(blockedByRetryAfter.status).toBe("throttled");
      if (blockedByRetryAfter.status === "throttled") {
        expect(blockedByRetryAfter.retryAfterMs).toBeGreaterThan(30_000);
      }

      // Advance host lease window as if the 45s cooldown elapsed, then verify baseline capture succeeds.
      await pool.query(
        "UPDATE host_leases SET next_allowed_at = NOW() - INTERVAL '1 second' WHERE host = $1",
        [hostName],
      );

      const successResult = await executeMonitorCheck(
        {
          db,
          env,
          logger,
          rescheduleJob: rescheduleSpy,
          runAdapter: async () => {
            const contentText = "Stable stock: 12 remaining";
            const structuredData = { httpStatus: 200 };
            return {
              sourceType: "WEB_STATIC",
              capturedAt: new Date().toISOString(),
              contentText,
              structuredData,
              numericObservation: null,
              contentHash: computeCaptureContentHash({ contentText, structuredData }),
              sourceRevision: '"v2"',
              warnings: [],
            };
          },
        },
        jobPayload,
      );

      expect(successResult).toMatchObject({
        status: "completed",
        runStatus: "SUCCEEDED_BASELINE",
        monitorStatus: "ACTIVE",
        duplicate: false,
      });

      const history = await listMonitorHistoryForOwner(db, {
        monitorId: monitor.id,
        ownerId: userId,
        limit: 10,
      });
      expect(history?.runs.length).toBe(2);
      expect(history?.snapshots.length).toBe(1);
    } finally {
      await boss.stop({ graceful: false });
      await pool.end();
    }
  });
});
