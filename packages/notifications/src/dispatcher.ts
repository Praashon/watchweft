// SPDX-License-Identifier: Apache-2.0
import {
  claimPendingOutboxBatch,
  recordNotificationDeliveryResult,
  type NotificationChannelRow,
  type NotificationChannelType,
  type NotificationOutboxRow,
  type WatchWeftDb,
} from "@watchweft/db";
import {
  decryptSecretJson,
  SecretDecryptionError,
  type EncryptionKeyring,
} from "@watchweft/security";
import { z } from "zod";
import { deliverEmailNotification, deliverWebPushNotification } from "./providers/email-push.js";
import {
  deliverCustomWebhookNotification,
  deliverDiscordNotification,
  deliverTelegramNotification,
} from "./providers/webhook-discord-telegram.js";
import type {
  DispatchMessage,
  ProviderDeliveryOutcome,
  TransportTestOverrides,
} from "./providers/dispatch-types.js";

const MAX_DELIVERY_ATTEMPTS = 5;

const AnyChannelConfigSchema = z.record(z.string(), z.unknown());

export async function dispatchToProvider(input: {
  type: NotificationChannelType;
  decryptedConfig: Record<string, unknown>;
  message: DispatchMessage;
  overrides?: TransportTestOverrides;
}): Promise<ProviderDeliveryOutcome> {
  switch (input.type) {
    case "IN_APP":
      return { ok: true, retryable: false, providerMessageId: input.message.eventId };
    case "DISCORD":
      return deliverDiscordNotification(input.decryptedConfig, input.message, input.overrides);
    case "TELEGRAM":
      return deliverTelegramNotification(input.decryptedConfig, input.message, input.overrides);
    case "WEBHOOK":
      return deliverCustomWebhookNotification(
        input.decryptedConfig,
        input.message,
        input.overrides,
      );
    case "EMAIL":
      return deliverEmailNotification(input.decryptedConfig, input.message, input.overrides);
    case "WEB_PUSH":
      return deliverWebPushNotification(input.decryptedConfig, input.message, input.overrides);
  }
}

export async function deliverSingleOutboxRow(input: {
  db: WatchWeftDb;
  outbox: NotificationOutboxRow;
  channel: NotificationChannelRow | null;
  keyring: EncryptionKeyring | null;
  overrides?: TransportTestOverrides;
}): Promise<ProviderDeliveryOutcome> {
  const attemptNumber = input.outbox.attemptCount + 1;
  const now = new Date();

  if (!input.channel) {
    await recordNotificationDeliveryResult(input.db, {
      outboxId: input.outbox.id,
      ownerId: input.outbox.ownerId,
      attemptNumber,
      status: "FAILED_PERMANENT",
      errorCode: "CHANNEL_MISSING",
      errorMessage: "Notification channel no longer exists",
      attemptedAt: now,
    });
    return {
      ok: false,
      retryable: false,
      errorCode: "CHANNEL_MISSING",
      errorMessage: "Notification channel no longer exists",
    };
  }

  let decryptedConfig: Record<string, unknown> = {};
  if (input.channel.type !== "IN_APP") {
    if (!input.keyring || !input.channel.encryptedConfig) {
      await recordNotificationDeliveryResult(input.db, {
        outboxId: input.outbox.id,
        ownerId: input.outbox.ownerId,
        attemptNumber,
        status: "FAILED_PERMANENT",
        errorCode: "ENCRYPTION_KEY_MISSING",
        errorMessage: "Notification encryption keyring is not configured",
        attemptedAt: now,
      });
      return {
        ok: false,
        retryable: false,
        errorCode: "ENCRYPTION_KEY_MISSING",
        errorMessage: "Notification encryption keyring is not configured",
      };
    }

    try {
      decryptedConfig = decryptSecretJson(
        input.channel.encryptedConfig,
        input.keyring,
        `channel:${input.channel.ownerId}:${input.channel.id}`,
        AnyChannelConfigSchema,
      );
    } catch (error: unknown) {
      const code = error instanceof SecretDecryptionError ? error.code : "SECRET_DECRYPTION_FAILED";
      await recordNotificationDeliveryResult(input.db, {
        outboxId: input.outbox.id,
        ownerId: input.outbox.ownerId,
        attemptNumber,
        status: "FAILED_PERMANENT",
        errorCode: code,
        errorMessage: "Could not decrypt stored channel credentials",
        attemptedAt: now,
      });
      return {
        ok: false,
        retryable: false,
        errorCode: code,
        errorMessage: "Could not decrypt stored channel credentials",
      };
    }
  }

  const outcome = await dispatchToProvider({
    type: input.channel.type,
    decryptedConfig,
    message: input.outbox.payload,
    overrides: input.overrides,
  });

  if (outcome.ok) {
    await recordNotificationDeliveryResult(input.db, {
      outboxId: input.outbox.id,
      ownerId: input.outbox.ownerId,
      attemptNumber,
      status: "SENT",
      providerMessageId: outcome.providerMessageId ?? null,
      httpStatus: outcome.httpStatus ?? null,
      attemptedAt: now,
    });
    return outcome;
  }

  const canRetry = outcome.retryable && attemptNumber < MAX_DELIVERY_ATTEMPTS;
  const retryDelaySeconds = Math.min(3600, 60 * 2 ** (attemptNumber - 1));
  await recordNotificationDeliveryResult(input.db, {
    outboxId: input.outbox.id,
    ownerId: input.outbox.ownerId,
    attemptNumber,
    status: canRetry ? "RETRY_SCHEDULED" : "FAILED_PERMANENT",
    httpStatus: outcome.httpStatus ?? null,
    errorCode: outcome.errorCode ?? "DELIVERY_FAILED",
    errorMessage: outcome.errorMessage ?? "Delivery failed",
    nextAttemptAt: canRetry ? new Date(now.getTime() + retryDelaySeconds * 1000) : null,
    attemptedAt: now,
  });

  return outcome;
}

export async function processPendingOutboxBatch(input: {
  db: WatchWeftDb;
  keyring: EncryptionKeyring | null;
  limit?: number;
  overrides?: TransportTestOverrides;
}): Promise<number> {
  const batch = await claimPendingOutboxBatch(input.db, {
    limit: input.limit ?? 20,
  });

  for (const item of batch) {
    await deliverSingleOutboxRow({
      db: input.db,
      outbox: item.outbox,
      channel: item.channel,
      keyring: input.keyring,
      overrides: input.overrides,
    });
  }

  return batch.length;
}
