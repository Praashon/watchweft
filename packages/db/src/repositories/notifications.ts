// SPDX-License-Identifier: Apache-2.0
import type { EncryptedEnvelope } from "@watchweft/security";
import { and, count, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import { auditLog } from "../schema/audit-log.js";
import type { NotificationChannelType, NotificationDeliveryState } from "../schema/enums.js";
import {
  notificationChannels,
  type NotificationChannelRow,
} from "../schema/notification-channels.js";
import {
  notificationDeliveries,
  notificationOutbox,
  type NotificationDeliveryRow,
  type NotificationOutboxRow,
} from "../schema/notifications.js";
import { AccountDeletedError } from "./errors.js";
import { getUserById } from "./users.js";

export interface SafeNotificationChannelView {
  id: string;
  ownerId: string;
  type: NotificationChannelType;
  label: string;
  maskedPreview: string;
  keyVersion: string;
  enabled: boolean;
  verifiedAt: Date | null;
  lastTestStatus: string | null;
  lastTestAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toSafeChannelView(row: NotificationChannelRow): SafeNotificationChannelView {
  return {
    id: row.id,
    ownerId: row.ownerId,
    type: row.type,
    label: row.label,
    maskedPreview: row.maskedPreview,
    keyVersion: row.keyVersion,
    enabled: row.enabled,
    verifiedAt: row.verifiedAt,
    lastTestStatus: row.lastTestStatus,
    lastTestAt: row.lastTestAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function ensureInAppChannelForOwner(
  db: WatchWeftDb,
  ownerId: string,
): Promise<NotificationChannelRow> {
  const existing = await db
    .select()
    .from(notificationChannels)
    .where(and(eq(notificationChannels.ownerId, ownerId), eq(notificationChannels.type, "IN_APP")))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  const inserted = await db
    .insert(notificationChannels)
    .values({
      ownerId,
      type: "IN_APP",
      label: "WatchWeft Alert Inbox",
      encryptedConfig: null,
      maskedPreview: "In-app inbox",
      keyVersion: "v1",
      enabled: true,
      verifiedAt: new Date(),
    })
    .returning();

  const row = inserted[0];
  if (!row) {
    throw new Error("Failed to ensure in-app notification channel");
  }
  return row;
}

export async function listChannelsForOwner(
  db: WatchWeftDb,
  ownerId: string,
): Promise<SafeNotificationChannelView[]> {
  await ensureInAppChannelForOwner(db, ownerId);
  const rows = await db
    .select()
    .from(notificationChannels)
    .where(eq(notificationChannels.ownerId, ownerId))
    .orderBy(desc(notificationChannels.createdAt), desc(notificationChannels.id));
  return rows.map(toSafeChannelView);
}

export async function getChannelRecordForOwner(
  db: WatchWeftDb,
  params: { id: string; ownerId: string },
): Promise<NotificationChannelRow | null> {
  const rows = await db
    .select()
    .from(notificationChannels)
    .where(
      and(eq(notificationChannels.id, params.id), eq(notificationChannels.ownerId, params.ownerId)),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function createChannelForOwner(
  db: WatchWeftDb,
  input: {
    id?: string;
    ownerId: string;
    type: NotificationChannelType;
    label: string;
    encryptedConfig: EncryptedEnvelope | null;
    maskedPreview: string;
    keyVersion: string;
    enabled?: boolean;
  },
): Promise<SafeNotificationChannelView> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.ownerId}))`);

    const user = await getUserById(tx, input.ownerId);
    if (!user || user.deletedAt !== null) {
      throw new AccountDeletedError(input.ownerId);
    }

    const totalRows = await tx
      .select({ total: count() })
      .from(notificationChannels)
      .where(eq(notificationChannels.ownerId, input.ownerId));
    if (Number(totalRows[0]?.total ?? 0) >= 25) {
      throw new Error("Channel quota exceeded (maximum 25 notification channels per account)");
    }

    const now = new Date();
    const inserted = await tx
      .insert(notificationChannels)
      .values({
        ...(input.id ? { id: input.id } : {}),
        ownerId: input.ownerId,
        type: input.type,
        label: input.label,
        encryptedConfig: input.encryptedConfig,
        maskedPreview: input.maskedPreview,
        keyVersion: input.keyVersion,
        enabled: input.enabled ?? true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const created = inserted[0];
    if (!created) {
      throw new Error("Failed to insert notification channel");
    }

    await tx.insert(auditLog).values({
      actorId: input.ownerId,
      action: "channel.created",
      resourceType: "notification_channel",
      resourceId: created.id,
      metadata: {
        type: created.type,
        label: created.label,
      },
    });

    return toSafeChannelView(created);
  });
}

export async function updateChannelForOwner(
  db: WatchWeftDb,
  params: {
    id: string;
    ownerId: string;
    patch: {
      label?: string;
      enabled?: boolean;
      encryptedConfig?: EncryptedEnvelope | null;
      maskedPreview?: string;
      keyVersion?: string;
      verifiedAt?: Date | null;
      lastTestStatus?: string | null;
      lastTestAt?: Date | null;
    };
  },
): Promise<SafeNotificationChannelView | null> {
  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(notificationChannels)
      .where(
        and(
          eq(notificationChannels.id, params.id),
          eq(notificationChannels.ownerId, params.ownerId),
        ),
      )
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      return null;
    }

    const updatedRows = await tx
      .update(notificationChannels)
      .set({
        ...(params.patch.label !== undefined ? { label: params.patch.label } : {}),
        ...(params.patch.enabled !== undefined ? { enabled: params.patch.enabled } : {}),
        ...(params.patch.encryptedConfig !== undefined
          ? { encryptedConfig: params.patch.encryptedConfig }
          : {}),
        ...(params.patch.maskedPreview !== undefined
          ? { maskedPreview: params.patch.maskedPreview }
          : {}),
        ...(params.patch.keyVersion !== undefined ? { keyVersion: params.patch.keyVersion } : {}),
        ...(params.patch.verifiedAt !== undefined ? { verifiedAt: params.patch.verifiedAt } : {}),
        ...(params.patch.lastTestStatus !== undefined
          ? { lastTestStatus: params.patch.lastTestStatus }
          : {}),
        ...(params.patch.lastTestAt !== undefined ? { lastTestAt: params.patch.lastTestAt } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationChannels.id, params.id),
          eq(notificationChannels.ownerId, params.ownerId),
        ),
      )
      .returning();

    const updated = updatedRows[0] ?? null;
    if (updated) {
      await tx.insert(auditLog).values({
        actorId: params.ownerId,
        action: params.patch.encryptedConfig !== undefined ? "channel.rotated" : "channel.updated",
        resourceType: "notification_channel",
        resourceId: updated.id,
        metadata: {
          changedFields: Object.keys(params.patch),
        },
      });
    }
    return updated ? toSafeChannelView(updated) : null;
  });
}

export async function deleteChannelForOwner(
  db: WatchWeftDb,
  params: { id: string; ownerId: string },
): Promise<{ id: string; label: string } | null> {
  return db.transaction(async (tx) => {
    const deletedRows = await tx
      .delete(notificationChannels)
      .where(
        and(
          eq(notificationChannels.id, params.id),
          eq(notificationChannels.ownerId, params.ownerId),
          sql`${notificationChannels.type} <> 'IN_APP'`,
        ),
      )
      .returning({ id: notificationChannels.id, label: notificationChannels.label });

    const deleted = deletedRows[0];
    if (!deleted) {
      return null;
    }

    await tx.insert(auditLog).values({
      actorId: params.ownerId,
      action: "channel.revoked",
      resourceType: "notification_channel",
      resourceId: deleted.id,
      metadata: {
        label: deleted.label,
      },
    });

    return deleted;
  });
}

export interface NotificationFeedResult {
  items: NotificationOutboxRow[];
  unreadCount: number;
  deliveries: NotificationDeliveryRow[];
}

export async function listNotificationsForOwner(
  db: WatchWeftDb,
  params: { ownerId: string; limit: number },
): Promise<NotificationFeedResult> {
  const [items, unreadRows] = await Promise.all([
    db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.ownerId, params.ownerId))
      .orderBy(desc(notificationOutbox.createdAt), desc(notificationOutbox.id))
      .limit(params.limit),
    db
      .select({ count: count() })
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.ownerId, params.ownerId),
          eq(notificationOutbox.channelType, "IN_APP"),
          isNull(notificationOutbox.readAt),
        ),
      ),
  ]);

  const outboxIds = items.map((item) => item.id);
  const deliveries =
    outboxIds.length > 0
      ? await db
          .select()
          .from(notificationDeliveries)
          .where(
            and(
              eq(notificationDeliveries.ownerId, params.ownerId),
              inArray(notificationDeliveries.outboxId, outboxIds),
            ),
          )
          .orderBy(desc(notificationDeliveries.attemptedAt))
      : [];

  return {
    items,
    unreadCount: Number(unreadRows[0]?.count ?? 0),
    deliveries,
  };
}

export async function markNotificationsReadForOwner(
  db: WatchWeftDb,
  params: { ownerId: string; outboxId?: string },
): Promise<number> {
  const now = new Date();
  const condition = params.outboxId
    ? and(
        eq(notificationOutbox.ownerId, params.ownerId),
        eq(notificationOutbox.id, params.outboxId),
        isNull(notificationOutbox.readAt),
      )
    : and(eq(notificationOutbox.ownerId, params.ownerId), isNull(notificationOutbox.readAt));

  const updated = await db
    .update(notificationOutbox)
    .set({ readAt: now, updatedAt: now })
    .where(condition)
    .returning({ id: notificationOutbox.id });

  return updated.length;
}

export async function claimPendingOutboxBatch(
  db: WatchWeftDb,
  options: { now?: Date; limit?: number } = {},
): Promise<Array<{ outbox: NotificationOutboxRow; channel: NotificationChannelRow | null }>> {
  const now = options.now ?? new Date();
  const limit = Math.min(50, Math.max(1, options.limit ?? 20));

  const claimedRows = await db.transaction(async (tx) => {
    const dueRows = await tx
      .select()
      .from(notificationOutbox)
      .where(
        and(
          inArray(notificationOutbox.state, ["PENDING", "RETRY_SCHEDULED"]),
          lte(notificationOutbox.nextAttemptAt, now),
        ),
      )
      .orderBy(notificationOutbox.nextAttemptAt, notificationOutbox.id)
      .limit(limit)
      .for("update", { skipLocked: true });

    const claimedIds = dueRows.map((row) => row.id);
    if (claimedIds.length === 0) {
      return [];
    }

    return tx
      .update(notificationOutbox)
      .set({
        state: "IN_PROGRESS",
        updatedAt: now,
      })
      .where(inArray(notificationOutbox.id, claimedIds))
      .returning();
  });

  if (claimedRows.length === 0) {
    return [];
  }

  const channelIds = Array.from(new Set(claimedRows.map((r) => r.channelId)));
  const channelRows = await db
    .select()
    .from(notificationChannels)
    .where(inArray(notificationChannels.id, channelIds));
  const channelMap = new Map(channelRows.map((row) => [row.id, row]));

  return claimedRows.map((outbox) => ({
    outbox,
    channel: channelMap.get(outbox.channelId) ?? null,
  }));
}

export async function recordNotificationDeliveryResult(
  db: WatchWeftDb,
  input: {
    outboxId: string;
    ownerId: string;
    attemptNumber: number;
    status: Exclude<NotificationDeliveryState, "PENDING" | "IN_PROGRESS">;
    providerMessageId?: string | null;
    httpStatus?: number | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    nextAttemptAt?: Date | null;
    attemptedAt?: Date;
  },
): Promise<void> {
  const attemptedAt = input.attemptedAt ?? new Date();
  const confirmedSentAt = input.status === "SENT" ? attemptedAt : null;

  await db.transaction(async (tx) => {
    await tx.insert(notificationDeliveries).values({
      outboxId: input.outboxId,
      ownerId: input.ownerId,
      attemptNumber: input.attemptNumber,
      status: input.status,
      providerMessageId: input.providerMessageId ?? null,
      httpStatus: input.httpStatus ?? null,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
      attemptedAt,
      sentAt: confirmedSentAt,
    });

    await tx
      .update(notificationOutbox)
      .set({
        state: input.status,
        attemptCount: input.attemptNumber,
        lastAttemptAt: attemptedAt,
        nextAttemptAt: input.nextAttemptAt ?? attemptedAt,
        sentAt: confirmedSentAt,
        providerMessageId: input.providerMessageId ?? null,
        lastErrorCode: input.errorCode ?? null,
        lastErrorMessage: input.errorMessage ?? null,
        updatedAt: attemptedAt,
      })
      .where(
        and(
          eq(notificationOutbox.id, input.outboxId),
          eq(notificationOutbox.ownerId, input.ownerId),
        ),
      );
  });
}
