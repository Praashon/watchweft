// SPDX-License-Identifier: Apache-2.0
import { checkDatabaseReadiness, createDb, createDbPool, loadRootEnv } from "@watchweft/db";
import { processPendingOutboxBatch } from "@watchweft/notifications";
import { parseEncryptionKeyring, type EncryptionKeyring } from "@watchweft/security";
import { parseWorkerEnv } from "./env.js";
import { executeMonitorCheck } from "./executor.js";
import { startHealthServer } from "./health-server.js";
import { createWorkerLogger } from "./logger.js";
import { createAndStartBoss, QUEUE_NAMES } from "./queues.js";
import { runRetentionCleanupPass, startSchedulerLoop } from "./scheduler.js";

loadRootEnv();

async function main(): Promise<void> {
  const logger = createWorkerLogger();
  const env = parseWorkerEnv();
  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);

  if (process.argv.includes("--health-check-once")) {
    try {
      const readiness = await checkDatabaseReadiness(pool);
      if (readiness.ok) {
        logger.info("Worker readiness check passed", { latencyMs: readiness.latencyMs });
        process.exitCode = 0;
      } else {
        logger.error("Worker readiness check failed", { errorCode: readiness.errorCode });
        process.exitCode = 1;
      }
    } finally {
      await pool.end();
    }
    return;
  }

  let bossStarted = false;
  const boss = await createAndStartBoss(env.DATABASE_URL, logger);
  bossStarted = true;

  await boss.work(
    QUEUE_NAMES.MONITOR_CHECK,
    {
      localConcurrency: env.WORKER_CONCURRENCY,
      pollingIntervalSeconds: 2,
    },
    async (jobs) => {
      for (const job of jobs) {
        await executeMonitorCheck(
          {
            db,
            env,
            logger,
            rescheduleJob: async (payload, delaySeconds) => {
              const throttleSuffix = payload.attemptOffset ?? 1;
              await boss.sendAfter(
                QUEUE_NAMES.MONITOR_CHECK,
                payload,
                {
                  singletonKey: `${payload.scheduledKey}:t${throttleSuffix}`,
                },
                delaySeconds,
              );
            },
          },
          job.data,
        );
      }
    },
  );

  await boss.work(
    QUEUE_NAMES.RETENTION_CLEANUP,
    {
      localConcurrency: 1,
      pollingIntervalSeconds: 5,
    },
    async () => {
      await runRetentionCleanupPass(db, env, logger);
    },
  );

  const scheduler = startSchedulerLoop({
    db,
    boss,
    env,
    logger,
  });

  let keyring: EncryptionKeyring | null = null;
  if (env.ENCRYPTION_MASTER_KEY) {
    try {
      keyring = parseEncryptionKeyring({
        primaryKeyBase64: env.ENCRYPTION_MASTER_KEY,
        primaryVersion: env.ENCRYPTION_KEY_VERSION,
        previousKeysJson: env.ENCRYPTION_PREVIOUS_KEYS,
      });
    } catch {
      logger.warn("Encryption master key invalid; encrypted notification dispatch disabled");
    }
  }

  let runningOutboxSweep = false;
  const outboxTimer = setInterval(() => {
    if (runningOutboxSweep) {
      return;
    }
    runningOutboxSweep = true;
    void processPendingOutboxBatch({
      db,
      keyring,
      limit: 20,
      overrides: {
        email: {
          resendApiKey: env.RESEND_API_KEY,
          emailFrom: env.EMAIL_FROM,
          smtpHost: env.SMTP_HOST,
          smtpPort: env.SMTP_PORT,
          smtpUser: env.SMTP_USER,
          smtpPass: env.SMTP_PASS,
        },
        webPush: {
          vapidPublicKey: env.VAPID_PUBLIC_KEY,
          vapidPrivateKey: env.VAPID_PRIVATE_KEY,
          vapidSubject: env.VAPID_SUBJECT,
        },
      },
    })
      .catch((error: unknown) => {
        logger.error("Outbox delivery sweep failed", {
          errorName: error instanceof Error ? error.name : "OutboxSweepError",
          errorMessage: error instanceof Error ? error.message : "Unknown outbox error",
        });
      })
      .finally(() => {
        runningOutboxSweep = false;
      });
  }, 5000);

  const healthServer = await startHealthServer({
    host: env.WORKER_HEALTH_HOST,
    port: env.WORKER_HEALTH_PORT,
    checkReadiness: () => checkDatabaseReadiness(pool),
    checkQueueReady: () => bossStarted,
  });

  logger.info("Worker queue engine and health server started", {
    nodeEnv: env.NODE_ENV,
    host: healthServer.host,
    port: healthServer.port,
    concurrency: env.WORKER_CONCURRENCY,
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info("Worker shutting down", { signal });

    try {
      clearInterval(outboxTimer);
      scheduler.stop();
      await boss.stop({ graceful: true, timeout: 10000 });
      await healthServer.close();
    } finally {
      await pool.end();
    }
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

main().catch((error: unknown) => {
  const logger = createWorkerLogger();
  const errorName = error instanceof Error ? error.name : "WorkerStartupError";
  const errorMessage = error instanceof Error ? error.message : "Unknown startup failure";
  logger.error("Worker failed to start", { errorName, errorMessage });
  process.exitCode = 1;
});
