// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { safePostJson, SsrfTransportError } from "@watchweft/security";
import {
  DiscordChannelConfigSchema,
  TelegramChannelConfigSchema,
  WebhookChannelConfigSchema,
} from "../schemas.js";
import {
  buildDeepLinkUrl,
  classifyHttpFailure,
  type DispatchMessage,
  type ProviderDeliveryOutcome,
  type TransportTestOverrides,
} from "./dispatch-types.js";

function mapSsrfPostError(error: unknown, fallbackMessage: string): ProviderDeliveryOutcome {
  if (error instanceof SsrfTransportError) {
    const retryable = error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR";
    return {
      ok: false,
      retryable,
      errorCode: error.code,
      errorMessage: error.message,
    };
  }
  return {
    ok: false,
    retryable: true,
    errorCode: "DELIVERY_NETWORK_ERROR",
    errorMessage: fallbackMessage,
  };
}

export async function deliverDiscordNotification(
  rawConfig: unknown,
  message: DispatchMessage,
  overrides: TransportTestOverrides = {},
): Promise<ProviderDeliveryOutcome> {
  const config = DiscordChannelConfigSchema.parse(rawConfig);
  const deepLink = buildDeepLinkUrl(overrides.appBaseUrl, message.deepLinkPath);

  const lines = [
    `**${message.monitorName}** (${message.sourceLabel})`,
    message.summary,
    ...(message.beforeValue || message.afterValue
      ? [`Change: \`${message.beforeValue ?? "none"}\` -> \`${message.afterValue ?? "none"}\``]
      : []),
    `Observed: ${message.observedAt}`,
    `Details: ${deepLink}`,
  ];

  try {
    const res = await safePostJson(
      config.webhookUrl,
      {
        content: lines.join("\n").slice(0, 1900),
      },
      {
        dnsResolver: overrides.dnsResolver,
        allowLoopbackForTests: overrides.allowLoopbackForTests,
      },
    );

    if (res.status >= 200 && res.status < 300) {
      return {
        ok: true,
        retryable: false,
        httpStatus: res.status,
      };
    }

    return classifyHttpFailure(res.status, "Discord webhook");
  } catch (error: unknown) {
    return mapSsrfPostError(error, "Discord webhook request failed");
  }
}

export async function deliverTelegramNotification(
  rawConfig: unknown,
  message: DispatchMessage,
  overrides: TransportTestOverrides = {},
): Promise<ProviderDeliveryOutcome> {
  const config = TelegramChannelConfigSchema.parse(rawConfig);
  const deepLink = buildDeepLinkUrl(overrides.appBaseUrl, message.deepLinkPath);
  const text = [
    `${message.monitorName} (${message.sourceLabel})`,
    message.summary,
    ...(message.beforeValue || message.afterValue
      ? [`Before: ${message.beforeValue ?? "none"} | After: ${message.afterValue ?? "none"}`]
      : []),
    `Observed: ${message.observedAt}`,
    `View: ${deepLink}`,
  ]
    .join("\n")
    .slice(0, 3800);

  const endpoint = `https://api.telegram.org/bot${encodeURIComponent(config.botToken)}/sendMessage`;

  try {
    const res = await safePostJson(
      endpoint,
      {
        chat_id: config.chatId,
        text,
        disable_web_page_preview: true,
      },
      {
        dnsResolver: overrides.dnsResolver,
        allowLoopbackForTests: overrides.allowLoopbackForTests,
      },
    );

    if (res.status >= 200 && res.status < 300) {
      let msgId: string | null = null;
      try {
        const parsed = JSON.parse(res.bodyText) as { result?: { message_id?: number } };
        if (typeof parsed.result?.message_id === "number") {
          msgId = String(parsed.result.message_id);
        }
      } catch {
        // Ignore unparseable Telegram metadata on 200.
      }
      return {
        ok: true,
        retryable: false,
        httpStatus: res.status,
        providerMessageId: msgId,
      };
    }

    return classifyHttpFailure(res.status, "Telegram Bot API");
  } catch (error: unknown) {
    return mapSsrfPostError(error, "Telegram request failed");
  }
}

export function buildSignedWebhookHeaders(input: {
  eventId: string;
  timestampSec: number;
  signingSecret: string;
  body: string;
}): Record<string, string> {
  const canonical = `${input.timestampSec}.${input.eventId}.${input.body}`;
  const sigHex = crypto
    .createHmac("sha256", input.signingSecret)
    .update(canonical, "utf8")
    .digest("hex");

  return {
    "x-watchweft-event-id": input.eventId,
    "x-watchweft-timestamp": String(input.timestampSec),
    "x-watchweft-signature": `v1=${sigHex}`,
  };
}

export async function deliverCustomWebhookNotification(
  rawConfig: unknown,
  message: DispatchMessage,
  overrides: TransportTestOverrides = {},
): Promise<ProviderDeliveryOutcome> {
  const config = WebhookChannelConfigSchema.parse(rawConfig);
  const deepLink = buildDeepLinkUrl(overrides.appBaseUrl, message.deepLinkPath);

  const payload = JSON.stringify({
    eventId: message.eventId,
    monitorId: message.monitorId,
    monitorName: message.monitorName,
    sourceLabel: message.sourceLabel,
    observedAt: message.observedAt,
    summary: message.summary,
    beforeValue: message.beforeValue ?? null,
    afterValue: message.afterValue ?? null,
    url: deepLink,
  });

  const headers = buildSignedWebhookHeaders({
    eventId: message.eventId,
    timestampSec: Math.floor(Date.now() / 1000),
    signingSecret: config.signingSecret,
    body: payload,
  });

  try {
    const res = await safePostJson(config.url, payload, {
      headers,
      dnsResolver: overrides.dnsResolver,
      allowLoopbackForTests: overrides.allowLoopbackForTests,
    });

    if (res.status >= 200 && res.status < 300) {
      return {
        ok: true,
        retryable: false,
        httpStatus: res.status,
        providerMessageId: message.eventId,
      };
    }

    return classifyHttpFailure(res.status, "Webhook destination");
  } catch (error: unknown) {
    return mapSsrfPostError(error, "Webhook destination request failed");
  }
}
