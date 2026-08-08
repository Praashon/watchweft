// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { encryptSecretJson, parseEncryptionKeyring } from "@watchweft/security";
import {
  claimPendingOutboxBatch,
  createChannelForOwner,
  createDb,
  createDbPool,
  createMonitorForOwner,
  createRuleForMonitorOwner,
  deleteChannelForOwner,
  deleteUserAccountData,
  ensureActiveUserProjection,
  listNotificationsForOwner,
  loadRootEnv,
  recordCaptureSuccessForOwner,
  recordNotificationDeliveryResult,
} from "../index.js";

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

describe("Milestone 6 PostgreSQL notification outbox integration suite", () => {
  it("runs clean migrations, writes atomic outbox rows, sets sent_at only on confirm, enforces IDOR, and revokes on delete", async () => {
    const baseUrl = process.env.DATABASE_URL;
    if (!baseUrl) {
      throw new Error("DATABASE_URL is required for PostgreSQL integration tests");
    }

    const tempDbName = `watchweft_m6_${crypto.randomBytes(4).toString("hex")}`;
    const adminPool = createDbPool(baseUrl);
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(tempDbName)}`);

    const testPool = createDbPool(withDatabaseName(baseUrl, tempDbName));
    try {
      await runMigrationsRaw(testPool);
      const db = createDb(testPool);
      const keyring = parseEncryptionKeyring({
        primaryKeyBase64: crypto.randomBytes(32).toString("base64"),
        primaryVersion: "v1",
      });

      const userA = `user_m6_a_${crypto.randomBytes(4).toString("hex")}`;
      const userB = `user_m6_b_${crypto.randomBytes(4).toString("hex")}`;
      await ensureActiveUserProjection(db, {
        id: userA,
        email: "a@example.invalid",
        displayName: "A",
      });
      await ensureActiveUserProjection(db, {
        id: userB,
        email: "b@example.invalid",
        displayName: "B",
      });

      const channelId = crypto.randomUUID();
      const envelope = encryptSecretJson(
        { url: "https://hooks.example.com/1", signingSecret: "secret-at-least-16-chars" },
        keyring,
        `channel:${userA}:${channelId}`,
      );
      await createChannelForOwner(db, {
        id: channelId,
        ownerId: userA,
        type: "WEBHOOK",
        label: "A Webhook",
        encryptedConfig: envelope,
        maskedPreview: "https://hooks.example.com/****",
        keyVersion: "v1",
      });

      // Tenant B cannot delete A's channel.
      const idorDelete = await deleteChannelForOwner(db, { id: channelId, ownerId: userB });
      expect(idorDelete).toBeNull();

      const monA = await createMonitorForOwner(db, {
        ownerId: userA,
        name: "M6 Monitor",
        sourceType: "WEB_STATIC",
        targetUrl: "https://example.com/m6",
        canonicalTarget: "https://example.com/m6",
        intervalSeconds: 1800,
        maxActiveMonitors: 15,
      });

      await createRuleForMonitorOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        name: "Price drop",
        ruleType: "ANY_TEXT_CHANGE",
        config: { caseInsensitive: false },
      });

      const t1 = new Date("2026-11-26T12:00:00.000Z");
      await recordCaptureSuccessForOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        scheduledKey: `sched:${monA.id}:1`,
        adapter: "WEB_STATIC",
        startedAt: t1,
        finishedAt: t1,
        httpStatus: 200,
        capture: {
          capturedAt: t1,
          contentText: "Before text",
          structuredData: {},
          contentHash: "h1",
          warnings: [],
        },
      });

      // Baseline produces 0 alerts.
      const afterBaseline = await listNotificationsForOwner(db, { ownerId: userA, limit: 10 });
      expect(afterBaseline.items.length).toBe(0);

      // Change produces diff, rule event, IN_APP SENT + WEBHOOK PENDING (sentAt null!).
      const t2 = new Date("2026-11-26T12:30:00.000Z");
      await recordCaptureSuccessForOwner(db, {
        monitorId: monA.id,
        ownerId: userA,
        scheduledKey: `sched:${monA.id}:2`,
        adapter: "WEB_STATIC",
        startedAt: t2,
        finishedAt: t2,
        httpStatus: 200,
        capture: {
          capturedAt: t2,
          contentText: "After text",
          structuredData: {},
          contentHash: "h2",
          warnings: [],
        },
      });

      const afterChange = await listNotificationsForOwner(db, { ownerId: userA, limit: 10 });
      expect(afterChange.items.length).toBe(2);
      const inAppItem = afterChange.items.find((i) => i.channelType === "IN_APP");
      const webhookItem = afterChange.items.find((i) => i.channelType === "WEBHOOK");
      expect(inAppItem?.state).toBe("SENT");
      expect(inAppItem?.sentAt).not.toBeNull();
      expect(webhookItem?.state).toBe("PENDING");
      expect(webhookItem?.sentAt).toBeNull();

      // Tenant B sees zero notifications from Tenant A.
      const tenantBFeed = await listNotificationsForOwner(db, { ownerId: userB, limit: 10 });
      expect(tenantBFeed.items.length).toBe(0);

      // Worker claims pending outbox item, records RETRY_SCHEDULED (sentAt still null!), then SENT (sentAt populated).
      const claimed = await claimPendingOutboxBatch(db, { now: t2, limit: 10 });
      expect(claimed.length).toBe(1);

      await recordNotificationDeliveryResult(db, {
        outboxId: webhookItem!.id,
        ownerId: userA,
        attemptNumber: 1,
        status: "RETRY_SCHEDULED",
        httpStatus: 503,
        errorCode: "UPSTREAM_RETRYABLE_HTTP",
        nextAttemptAt: new Date(t2.getTime() + 60_000),
      });

      const afterRetryFeed = await listNotificationsForOwner(db, { ownerId: userA, limit: 10 });
      const webhookAfterRetry = afterRetryFeed.items.find((i) => i.id === webhookItem!.id);
      expect(webhookAfterRetry?.state).toBe("RETRY_SCHEDULED");
      expect(webhookAfterRetry?.sentAt).toBeNull();

      await recordNotificationDeliveryResult(db, {
        outboxId: webhookItem!.id,
        ownerId: userA,
        attemptNumber: 2,
        status: "SENT",
        httpStatus: 200,
        providerMessageId: "ok-2",
      });

      const afterSentFeed = await listNotificationsForOwner(db, { ownerId: userA, limit: 10 });
      const webhookAfterSent = afterSentFeed.items.find((i) => i.id === webhookItem!.id);
      expect(webhookAfterSent?.state).toBe("SENT");
      expect(webhookAfterSent?.sentAt).not.toBeNull();

      // Deleting user A revokes channels & monitors cleanly.
      await deleteUserAccountData(db, userA, "test_delete");
      const channelsAfterDelete = await testPool.query(
        "SELECT id FROM notification_channels WHERE owner_id = $1",
        [userA],
      );
      expect(channelsAfterDelete.rows.length).toBe(0);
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
