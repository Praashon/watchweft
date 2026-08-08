// SPDX-License-Identifier: Apache-2.0
import { desc, eq, sql } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import { auditLog } from "../schema/audit-log.js";
import { diffEvents } from "../schema/diff-events.js";
import { monitorRules } from "../schema/monitor-rules.js";
import { monitorRuns } from "../schema/monitor-runs.js";
import { monitors } from "../schema/monitors.js";
import { notificationChannels } from "../schema/notification-channels.js";
import { notificationDeliveries, notificationOutbox } from "../schema/notifications.js";
import { ruleEvents } from "../schema/rule-events.js";
import { snapshots } from "../schema/snapshots.js";
import { appUsers, type AppUserRow } from "../schema/users.js";
import { AccountDeletedError } from "./errors.js";

export type DbTransaction = Parameters<Parameters<WatchWeftDb["transaction"]>[0]>[0];
export type DbExecutor = WatchWeftDb | DbTransaction;

export interface UserProjectionInput {
  id: string;
  email: string | null;
  displayName: string | null;
}

export async function getUserById(db: DbExecutor, userId: string): Promise<AppUserRow | null> {
  const rows = await db.select().from(appUsers).where(eq(appUsers.id, userId)).limit(1);
  return rows[0] ?? null;
}

export async function ensureActiveUserProjection(
  db: WatchWeftDb,
  input: UserProjectionInput,
): Promise<AppUserRow> {
  return db.transaction(async (tx) => {
    const existing = await getUserById(tx, input.id);

    if (existing) {
      if (existing.deletedAt !== null) {
        throw new AccountDeletedError(input.id);
      }

      const nextEmail = input.email ?? existing.email;
      const nextDisplayName = input.displayName ?? existing.displayName;

      if (nextEmail !== existing.email || nextDisplayName !== existing.displayName) {
        const updatedRows = await tx
          .update(appUsers)
          .set({
            email: nextEmail,
            displayName: nextDisplayName,
            updatedAt: new Date(),
          })
          .where(eq(appUsers.id, input.id))
          .returning();
        if (updatedRows[0]) {
          return updatedRows[0];
        }
      }

      return existing;
    }

    await tx
      .insert(appUsers)
      .values({
        id: input.id,
        email: input.email,
        displayName: input.displayName,
      })
      .onConflictDoNothing({ target: appUsers.id });

    const created = await getUserById(tx, input.id);
    if (!created) {
      throw new Error("Failed to create user projection");
    }
    if (created.deletedAt !== null) {
      throw new AccountDeletedError(input.id);
    }

    return created;
  });
}

export async function syncUserFromWebhook(
  tx: DbExecutor,
  input: UserProjectionInput,
): Promise<AppUserRow> {
  const existing = await getUserById(tx, input.id);

  if (existing && existing.deletedAt !== null) {
    await tx.insert(auditLog).values({
      actorId: input.id,
      action: "user.webhook_ignored_deleted",
      resourceType: "app_user",
      resourceId: input.id,
      metadata: {},
    });
    return existing;
  }

  const now = new Date();
  const rows = await tx
    .insert(appUsers)
    .values({
      id: input.id,
      email: input.email,
      displayName: input.displayName,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: appUsers.id,
      set: {
        email: input.email,
        displayName: input.displayName,
        updatedAt: now,
      },
    })
    .returning();

  const synced = rows[0];
  if (!synced) {
    throw new Error("Failed to sync user from webhook");
  }

  await tx.insert(auditLog).values({
    actorId: input.id,
    action: existing ? "user.updated_from_webhook" : "user.created_from_webhook",
    resourceType: "app_user",
    resourceId: input.id,
    metadata: {},
  });

  return synced;
}

export async function deleteUserAccountDataInTx(
  tx: DbExecutor,
  userId: string,
  reason: "user_requested" | "clerk_webhook" = "user_requested",
): Promise<{ deletedMonitorCount: number }> {
  // Serialize against concurrent monitor creations for the same user.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}))`);

  const deletedMonitors = await tx
    .delete(monitors)
    .where(eq(monitors.ownerId, userId))
    .returning({ id: monitors.id });

  const deletedChannels = await tx
    .delete(notificationChannels)
    .where(eq(notificationChannels.ownerId, userId))
    .returning({ id: notificationChannels.id });

  const now = new Date();
  const existing = await getUserById(tx, userId);

  if (existing) {
    await tx
      .update(appUsers)
      .set({
        email: null,
        displayName: null,
        deletedAt: existing.deletedAt ?? now,
        updatedAt: now,
      })
      .where(eq(appUsers.id, userId));
  } else {
    // Tombstone unknown IDs too so an out-of-order webhook delete cannot be revived later.
    await tx
      .insert(appUsers)
      .values({
        id: userId,
        email: null,
        displayName: null,
        deletedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appUsers.id,
        set: {
          email: null,
          displayName: null,
          deletedAt: now,
          updatedAt: now,
        },
      });
  }

  await tx.insert(auditLog).values({
    actorId: userId,
    action: "account.deleted",
    resourceType: "app_user",
    resourceId: userId,
    metadata: {
      reason,
      deletedMonitorCount: deletedMonitors.length,
      deletedChannelCount: deletedChannels.length,
    },
  });

  return {
    deletedMonitorCount: deletedMonitors.length,
  };
}

export async function deleteUserAccountData(
  db: WatchWeftDb,
  userId: string,
  reason: "user_requested" | "clerk_webhook" = "user_requested",
): Promise<{ deletedMonitorCount: number }> {
  return db.transaction(async (tx) => deleteUserAccountDataInTx(tx, userId, reason));
}

export async function updateUserTimezone(
  db: WatchWeftDb,
  input: { userId: string; timezone: string },
): Promise<AppUserRow> {
  const existing = await getUserById(db, input.userId);
  if (!existing) {
    throw new Error("User projection not found");
  }
  if (existing.deletedAt !== null) {
    throw new AccountDeletedError(input.userId);
  }

  const rows = await db
    .update(appUsers)
    .set({
      timezone: input.timezone,
      updatedAt: new Date(),
    })
    .where(eq(appUsers.id, input.userId))
    .returning();

  const updated = rows[0];
  if (!updated) {
    throw new Error("Failed to update user timezone");
  }
  return updated;
}

export async function exportUserAccountData(db: WatchWeftDb, userId: string) {
  const user = await getUserById(db, userId);
  if (!user) {
    throw new Error("User projection not found");
  }
  if (user.deletedAt !== null) {
    throw new AccountDeletedError(userId);
  }

  const [
    userMonitors,
    userRules,
    userRuns,
    userSnapshots,
    userDiffs,
    userRuleEvents,
    userChannels,
    userOutbox,
    userDeliveries,
  ] = await Promise.all([
    db
      .select()
      .from(monitors)
      .where(eq(monitors.ownerId, userId))
      .orderBy(desc(monitors.createdAt)),
    db
      .select()
      .from(monitorRules)
      .where(eq(monitorRules.ownerId, userId))
      .orderBy(desc(monitorRules.createdAt)),
    db
      .select()
      .from(monitorRuns)
      .where(eq(monitorRuns.ownerId, userId))
      .orderBy(desc(monitorRuns.startedAt))
      .limit(500),
    db
      .select()
      .from(snapshots)
      .where(eq(snapshots.ownerId, userId))
      .orderBy(desc(snapshots.capturedAt))
      .limit(500),
    db
      .select()
      .from(diffEvents)
      .where(eq(diffEvents.ownerId, userId))
      .orderBy(desc(diffEvents.createdAt))
      .limit(500),
    db
      .select()
      .from(ruleEvents)
      .where(eq(ruleEvents.ownerId, userId))
      .orderBy(desc(ruleEvents.createdAt))
      .limit(500),
    // Never include encryptedConfig, iv, authTag, or keyVersion in exports.
    db
      .select({
        id: notificationChannels.id,
        type: notificationChannels.type,
        label: notificationChannels.label,
        maskedPreview: notificationChannels.maskedPreview,
        enabled: notificationChannels.enabled,
        verifiedAt: notificationChannels.verifiedAt,
        lastTestStatus: notificationChannels.lastTestStatus,
        lastTestAt: notificationChannels.lastTestAt,
        createdAt: notificationChannels.createdAt,
        updatedAt: notificationChannels.updatedAt,
      })
      .from(notificationChannels)
      .where(eq(notificationChannels.ownerId, userId))
      .orderBy(desc(notificationChannels.createdAt)),
    db
      .select({
        id: notificationOutbox.id,
        monitorId: notificationOutbox.monitorId,
        ruleId: notificationOutbox.ruleId,
        channelId: notificationOutbox.channelId,
        channelType: notificationOutbox.channelType,
        state: notificationOutbox.state,
        attemptCount: notificationOutbox.attemptCount,
        sentAt: notificationOutbox.sentAt,
        readAt: notificationOutbox.readAt,
        payload: notificationOutbox.payload,
        createdAt: notificationOutbox.createdAt,
      })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.ownerId, userId))
      .orderBy(desc(notificationOutbox.createdAt))
      .limit(500),
    db
      .select()
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.ownerId, userId))
      .orderBy(desc(notificationDeliveries.attemptedAt))
      .limit(500),
  ]);

  return {
    exportedAtUtc: new Date().toISOString(),
    account: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      timezone: user.timezone,
      createdAt: user.createdAt.toISOString(),
    },
    monitors: userMonitors,
    rules: userRules,
    runs: userRuns,
    snapshots: userSnapshots,
    diffEvents: userDiffs,
    ruleEvents: userRuleEvents,
    notificationChannels: userChannels,
    notifications: userOutbox,
    notificationDeliveries: userDeliveries,
  };
}
