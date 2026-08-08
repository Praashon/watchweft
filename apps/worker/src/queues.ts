// SPDX-License-Identifier: Apache-2.0
import { PgBoss } from "pg-boss";
import { z } from "zod";
import type { Logger } from "./logger.js";

export const QUEUE_NAMES = {
  MONITOR_CHECK: "monitor.check",
  NOTIFICATION_DELIVER: "notification.deliver",
  RETENTION_CLEANUP: "retention.cleanup",
} as const;

export const MonitorCheckJobSchema = z.object({
  monitorId: z.string().uuid(),
  ownerId: z.string().min(1),
  scheduledKey: z.string().min(1),
  canonicalTarget: z.string().url(),
  sourceType: z.string().min(1),
  trigger: z.enum(["scheduled", "manual"]).default("scheduled"),
  attemptOffset: z.number().int().min(0).max(20).optional(),
  correlationId: z.string().min(1).optional(),
});

export type MonitorCheckJobPayload = z.infer<typeof MonitorCheckJobSchema>;

export async function createAndStartBoss(databaseUrl: string, logger: Logger): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: databaseUrl,
  });

  boss.on("error", (error) => {
    logger.error("Queue engine error", {
      errorName: error instanceof Error ? error.name : "QueueError",
      errorMessage: error instanceof Error ? error.message : "Unknown queue failure",
    });
  });

  await boss.start();

  await boss.createQueue(QUEUE_NAMES.MONITOR_CHECK, {
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 180,
    retentionSeconds: 86400,
    deleteAfterSeconds: 86400,
  });

  await boss.createQueue(QUEUE_NAMES.NOTIFICATION_DELIVER, {
    policy: "exclusive",
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 120,
    retentionSeconds: 86400,
    deleteAfterSeconds: 86400,
  });

  await boss.createQueue(QUEUE_NAMES.RETENTION_CLEANUP, {
    retryLimit: 1,
    retryDelay: 60,
    expireInSeconds: 600,
    retentionSeconds: 86400,
    deleteAfterSeconds: 86400,
  });

  return boss;
}
