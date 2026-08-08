// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import {
  ChannelNotFoundError,
  createChannelForOwner,
  deleteChannelForOwner,
  ensureActiveUserProjection,
  getChannelRecordForOwner,
  getDb,
  listChannelsForOwner,
  listNotificationsForOwner,
  markNotificationsReadForOwner,
  updateChannelForOwner,
  type NotificationChannelType,
  type NotificationDeliveryRow,
  type NotificationOutboxRow,
  type SafeNotificationChannelView,
} from "@watchweft/db";
import { dispatchToProvider, encryptChannelConfig } from "@watchweft/notifications";
import {
  decryptSecretJson,
  parseEncryptionKeyring,
  type EncryptionKeyring,
} from "@watchweft/security";
import { z } from "zod";
import type { AuthenticatedActor } from "@/lib/auth/types";
import { parseWebEnv } from "@/lib/env";
import { PreviewTargetError, RateLimitExceededError } from "@/lib/http";

export const ChannelIdParamSchema = z.string().uuid("Channel id must be a valid UUID");

export const ExternalChannelTypeSchema = z.enum([
  "DISCORD",
  "TELEGRAM",
  "WEBHOOK",
  "EMAIL",
  "WEB_PUSH",
]);

export const CreateChannelRequestSchema = z.object({
  type: ExternalChannelTypeSchema,
  label: z
    .string()
    .trim()
    .min(1, "Give this alert destination a short name")
    .max(80, "Name must be 80 characters or fewer"),
  config: z.unknown(),
});

export const UpdateChannelRequestSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    config: z.unknown().optional(),
  })
  .refine((v) => v.label !== undefined || v.enabled !== undefined || v.config !== undefined, {
    message: "At least one updatable field is required",
  });

export const NotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export const MarkNotificationsReadSchema = z.object({
  outboxId: z.string().uuid().optional(),
});

const CHANNEL_TEST_COOLDOWN_MS = 10_000;
const testLastSentByChannel = new Map<string, number>();

function getRequiredKeyring(): EncryptionKeyring {
  const masterKey = process.env.ENCRYPTION_MASTER_KEY?.trim();
  if (!masterKey) {
    throw new PreviewTargetError(
      "ENCRYPTION_NOT_CONFIGURED",
      "Server secret encryption key (ENCRYPTION_MASTER_KEY) is not configured.",
      503,
    );
  }
  try {
    return parseEncryptionKeyring({
      primaryKeyBase64: masterKey,
      primaryVersion: process.env.ENCRYPTION_KEY_VERSION || "v1",
      previousKeysJson: process.env.ENCRYPTION_PREVIOUS_KEYS,
    });
  } catch (error: unknown) {
    throw new PreviewTargetError(
      "ENCRYPTION_KEY_INVALID",
      error instanceof Error ? error.message : "Invalid ENCRYPTION_MASTER_KEY configuration",
      503,
    );
  }
}

export interface SerializedChannel {
  id: string;
  type: NotificationChannelType;
  label: string;
  maskedPreview: string;
  keyVersion: string;
  enabled: boolean;
  verifiedAt: string | null;
  lastTestStatus: string | null;
  lastTestAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function serializeChannel(view: SafeNotificationChannelView): SerializedChannel {
  return {
    id: view.id,
    type: view.type,
    label: view.label,
    maskedPreview: view.maskedPreview,
    keyVersion: view.keyVersion,
    enabled: view.enabled,
    verifiedAt: view.verifiedAt ? view.verifiedAt.toISOString() : null,
    lastTestStatus: view.lastTestStatus,
    lastTestAt: view.lastTestAt ? view.lastTestAt.toISOString() : null,
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}

export interface SerializedNotificationItem {
  id: string;
  monitorId: string;
  channelId: string;
  channelType: NotificationChannelType;
  state: NotificationOutboxRow["state"];
  attemptCount: number;
  sentAt: string | null;
  readAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  payload: NotificationOutboxRow["payload"];
  createdAt: string;
}

export interface SerializedNotificationDelivery {
  id: string;
  outboxId: string;
  attemptNumber: number;
  status: NotificationDeliveryRow["status"];
  errorCode: string | null;
  errorMessage: string | null;
  attemptedAt: string;
  sentAt: string | null;
}

export async function listUserChannels(actor: AuthenticatedActor) {
  const db = getDb();
  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const rows = await listChannelsForOwner(db, actor.userId);
  return rows.map(serializeChannel);
}

export async function createUserChannel(actor: AuthenticatedActor, rawBody: unknown) {
  const input = CreateChannelRequestSchema.parse(rawBody);
  const keyring = getRequiredKeyring();
  const channelId = crypto.randomUUID();

  const prepared = encryptChannelConfig({
    type: input.type,
    rawConfig: input.config,
    keyring,
    aad: `channel:${actor.userId}:${channelId}`,
  });

  const db = getDb();
  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const created = await createChannelForOwner(db, {
    id: channelId,
    ownerId: actor.userId,
    type: input.type,
    label: input.label,
    encryptedConfig: prepared.encryptedConfig,
    maskedPreview: prepared.maskedPreview,
    keyVersion: prepared.keyVersion,
    enabled: true,
  });

  return serializeChannel(created);
}

export async function updateUserChannel(
  actor: AuthenticatedActor,
  rawChannelId: string,
  rawBody: unknown,
) {
  const channelId = ChannelIdParamSchema.parse(rawChannelId);
  const input = UpdateChannelRequestSchema.parse(rawBody);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const existing = await getChannelRecordForOwner(db, {
    id: channelId,
    ownerId: actor.userId,
  });
  if (!existing) {
    throw new ChannelNotFoundError(channelId);
  }

  let rotatedFields:
    | {
        encryptedConfig: ReturnType<typeof encryptChannelConfig>["encryptedConfig"];
        maskedPreview: string;
        keyVersion: string;
      }
    | undefined;

  if (input.config !== undefined && existing.type !== "IN_APP") {
    const keyring = getRequiredKeyring();
    rotatedFields = encryptChannelConfig({
      type: existing.type,
      rawConfig: input.config,
      keyring,
      aad: `channel:${actor.userId}:${channelId}`,
    });
  }

  const updated = await updateChannelForOwner(db, {
    id: channelId,
    ownerId: actor.userId,
    patch: {
      label: input.label,
      enabled: input.enabled,
      ...(rotatedFields ?? {}),
    },
  });

  if (!updated) {
    throw new ChannelNotFoundError(channelId);
  }

  return serializeChannel(updated);
}

export async function deleteUserChannel(actor: AuthenticatedActor, rawChannelId: string) {
  const channelId = ChannelIdParamSchema.parse(rawChannelId);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const deleted = await deleteChannelForOwner(db, {
    id: channelId,
    ownerId: actor.userId,
  });

  if (!deleted) {
    throw new ChannelNotFoundError(channelId);
  }

  return deleted;
}

export async function sendChannelTestDelivery(actor: AuthenticatedActor, rawChannelId: string) {
  const channelId = ChannelIdParamSchema.parse(rawChannelId);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const channel = await getChannelRecordForOwner(db, {
    id: channelId,
    ownerId: actor.userId,
  });
  if (!channel) {
    throw new ChannelNotFoundError(channelId);
  }

  const nowMs = Date.now();
  const lastTestMs = testLastSentByChannel.get(channelId);
  if (lastTestMs && nowMs - lastTestMs < CHANNEL_TEST_COOLDOWN_MS) {
    const waitSeconds = Math.max(
      1,
      Math.ceil((CHANNEL_TEST_COOLDOWN_MS - (nowMs - lastTestMs)) / 1000),
    );
    throw new RateLimitExceededError(
      `Wait ${waitSeconds} seconds before sending another test alert.`,
      waitSeconds,
    );
  }
  testLastSentByChannel.set(channelId, nowMs);

  let decryptedConfig: Record<string, unknown> = {};
  if (channel.type !== "IN_APP") {
    const keyring = getRequiredKeyring();
    if (!channel.encryptedConfig) {
      throw new PreviewTargetError("CHANNEL_CONFIG_MISSING", "Channel configuration is empty", 400);
    }
    decryptedConfig = decryptSecretJson(
      channel.encryptedConfig,
      keyring,
      `channel:${actor.userId}:${channel.id}`,
      z.record(z.string(), z.unknown()),
    );
  }

  const env = parseWebEnv();
  const outcome = await dispatchToProvider({
    type: channel.type,
    decryptedConfig,
    message: {
      eventId: `test:${crypto.randomUUID()}`,
      monitorId: "00000000-0000-0000-0000-000000000000",
      monitorName: "WatchWeft Test Alert",
      sourceLabel: "TEST",
      observedAt: new Date(nowMs).toISOString(),
      summary: "Test delivery confirmed from WatchWeft.",
      deepLinkPath: "/alerts",
    },
    overrides: {
      appBaseUrl: env.APP_BASE_URL,
      email: {
        resendApiKey: process.env.RESEND_API_KEY,
        emailFrom: process.env.EMAIL_FROM,
        smtpHost: process.env.SMTP_HOST,
        smtpPort: process.env.SMTP_PORT ? Number.parseInt(process.env.SMTP_PORT, 10) : undefined,
        smtpUser: process.env.SMTP_USER,
        smtpPass: process.env.SMTP_PASS,
      },
      webPush: {
        vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
        vapidPrivateKey: process.env.VAPID_PRIVATE_KEY,
        vapidSubject: process.env.VAPID_SUBJECT,
      },
    },
  });

  const now = new Date();
  await updateChannelForOwner(db, {
    id: channel.id,
    ownerId: actor.userId,
    patch: {
      lastTestStatus: outcome.ok ? "SENT" : (outcome.errorCode ?? "FAILED"),
      lastTestAt: now,
      ...(outcome.ok ? { verifiedAt: now } : {}),
    },
  });

  return outcome;
}

export async function listUserNotifications(actor: AuthenticatedActor, rawQuery: unknown) {
  const query = NotificationsQuerySchema.parse(rawQuery);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const feed = await listNotificationsForOwner(db, {
    ownerId: actor.userId,
    limit: query.limit,
  });

  return {
    items: feed.items.map((row): SerializedNotificationItem => ({
      id: row.id,
      monitorId: row.monitorId,
      channelId: row.channelId,
      channelType: row.channelType,
      state: row.state,
      attemptCount: row.attemptCount,
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
      readAt: row.readAt ? row.readAt.toISOString() : null,
      lastErrorCode: row.lastErrorCode,
      lastErrorMessage: row.lastErrorMessage,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
    })),
    unreadCount: feed.unreadCount,
    deliveries: feed.deliveries.map((row): SerializedNotificationDelivery => ({
      id: row.id,
      outboxId: row.outboxId,
      attemptNumber: row.attemptNumber,
      status: row.status,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      attemptedAt: row.attemptedAt.toISOString(),
      sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    })),
  };
}

export async function markUserNotificationsRead(actor: AuthenticatedActor, rawBody: unknown) {
  const input = MarkNotificationsReadSchema.parse(rawBody ?? {});
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const markedCount = await markNotificationsReadForOwner(db, {
    ownerId: actor.userId,
    outboxId: input.outboxId,
  });

  return { markedCount };
}
