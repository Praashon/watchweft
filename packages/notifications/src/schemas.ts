// SPDX-License-Identifier: Apache-2.0
import type { NotificationChannelType } from "@watchweft/db";
import {
  encryptSecretJson,
  maskSecretValue,
  maskWebhookUrl,
  validateTargetUrl,
  type EncryptedEnvelope,
  type EncryptionKeyring,
} from "@watchweft/security";
import { z } from "zod";

export const DiscordChannelConfigSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .url("Discord webhook must be a valid HTTPS URL")
    .refine((value) => {
      try {
        const u = validateTargetUrl(value, { requireHttps: true });
        return (
          (u.hostname === "discord.com" || u.hostname === "discordapp.com") &&
          u.pathname.startsWith("/api/webhooks/")
        );
      } catch {
        return false;
      }
    }, "Must be a valid https://discord.com/api/webhooks/... URL"),
});

export const TelegramChannelConfigSchema = z.object({
  botToken: z.string().trim().min(10, "Telegram bot token is required").max(256),
  chatId: z.string().trim().min(1, "Telegram chat ID is required").max(100),
});

export const WebhookChannelConfigSchema = z.object({
  url: z
    .string()
    .trim()
    .url("Webhook URL must be a valid HTTPS address")
    .refine((value) => {
      try {
        validateTargetUrl(value, { requireHttps: true });
        return true;
      } catch {
        return false;
      }
    }, "Webhook destination must use public https:// without embedded credentials"),
  signingSecret: z
    .string()
    .trim()
    .min(16, "Signing secret must be at least 16 characters")
    .max(256),
});

export const EmailChannelConfigSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(320),
});

export const WebPushChannelConfigSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url("Push endpoint must be a valid HTTPS URL")
    .refine((value) => {
      try {
        validateTargetUrl(value, { requireHttps: true });
        return true;
      } catch {
        return false;
      }
    }, "Push endpoint must be a valid public https:// URL"),
  keys: z.object({
    p256dh: z.string().trim().min(10).max(512),
    auth: z.string().trim().min(10).max(512),
  }),
});

export type DiscordChannelConfig = z.infer<typeof DiscordChannelConfigSchema>;
export type TelegramChannelConfig = z.infer<typeof TelegramChannelConfigSchema>;
export type WebhookChannelConfig = z.infer<typeof WebhookChannelConfigSchema>;
export type EmailChannelConfig = z.infer<typeof EmailChannelConfigSchema>;
export type WebPushChannelConfig = z.infer<typeof WebPushChannelConfigSchema>;

function maskEmailAddress(email: string): string {
  const [localPart, domain] = email.split("@");
  if (!localPart || !domain) {
    return "****@****";
  }
  const visible = localPart.length <= 2 ? localPart.slice(0, 1) : localPart.slice(0, 2);
  return `${visible}****@${domain}`;
}

export function buildMaskedChannelPreview(
  type: NotificationChannelType,
  validated: unknown,
): string {
  switch (type) {
    case "IN_APP":
      return "In-app inbox";
    case "DISCORD": {
      const cfg = DiscordChannelConfigSchema.parse(validated);
      return maskWebhookUrl(cfg.webhookUrl);
    }
    case "TELEGRAM": {
      const cfg = TelegramChannelConfigSchema.parse(validated);
      return `Chat ${cfg.chatId} (${maskSecretValue(cfg.botToken)})`;
    }
    case "WEBHOOK": {
      const cfg = WebhookChannelConfigSchema.parse(validated);
      return `${maskWebhookUrl(cfg.url)} (secret ${maskSecretValue(cfg.signingSecret)})`;
    }
    case "EMAIL": {
      const cfg = EmailChannelConfigSchema.parse(validated);
      return maskEmailAddress(cfg.email);
    }
    case "WEB_PUSH": {
      const cfg = WebPushChannelConfigSchema.parse(validated);
      return maskWebhookUrl(cfg.endpoint);
    }
  }
}

export function validateChannelConfig(
  type: NotificationChannelType,
  rawConfig: unknown,
): Record<string, unknown> {
  switch (type) {
    case "IN_APP":
      return {};
    case "DISCORD":
      return DiscordChannelConfigSchema.parse(rawConfig);
    case "TELEGRAM":
      return TelegramChannelConfigSchema.parse(rawConfig);
    case "WEBHOOK":
      return WebhookChannelConfigSchema.parse(rawConfig);
    case "EMAIL":
      return EmailChannelConfigSchema.parse(rawConfig);
    case "WEB_PUSH":
      return WebPushChannelConfigSchema.parse(rawConfig);
  }
}

export function encryptChannelConfig(input: {
  type: NotificationChannelType;
  rawConfig: unknown;
  keyring: EncryptionKeyring;
  aad: string;
}): {
  encryptedConfig: EncryptedEnvelope | null;
  maskedPreview: string;
  keyVersion: string;
} {
  if (input.type === "IN_APP") {
    return {
      encryptedConfig: null,
      maskedPreview: "In-app inbox",
      keyVersion: input.keyring.primaryVersion,
    };
  }

  const validated = validateChannelConfig(input.type, input.rawConfig);
  const maskedPreview = buildMaskedChannelPreview(input.type, validated);
  const encryptedConfig = encryptSecretJson(validated, input.keyring, input.aad);

  return {
    encryptedConfig,
    maskedPreview,
    keyVersion: encryptedConfig.version,
  };
}
