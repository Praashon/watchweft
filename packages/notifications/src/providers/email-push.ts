// SPDX-License-Identifier: Apache-2.0
import { safePostJson, SsrfTransportError } from "@watchweft/security";
import nodemailer from "nodemailer";
import { sendNotification, setVapidDetails } from "web-push";
import { EmailChannelConfigSchema, WebPushChannelConfigSchema } from "../schemas.js";
import {
  buildDeepLinkUrl,
  classifyHttpFailure,
  type DispatchMessage,
  type ProviderDeliveryOutcome,
  type TransportTestOverrides,
} from "./dispatch-types.js";

export async function deliverEmailNotification(
  rawConfig: unknown,
  message: DispatchMessage,
  overrides: TransportTestOverrides = {},
): Promise<ProviderDeliveryOutcome> {
  const config = EmailChannelConfigSchema.parse(rawConfig);
  const emailSettings = overrides.email ?? {};
  const deepLink = buildDeepLinkUrl(overrides.appBaseUrl, message.deepLinkPath);
  const subject = `[WatchWeft] ${message.monitorName}: ${message.summary}`.slice(0, 140);
  const bodyLines = [
    `Monitor: ${message.monitorName}`,
    `Summary: ${message.summary}`,
    ...(message.beforeValue || message.afterValue
      ? [`Before: ${message.beforeValue ?? "none"}`, `After: ${message.afterValue ?? "none"}`]
      : []),
    `Observed: ${message.observedAt}`,
    `Open details: ${deepLink}`,
  ];
  const textBody = bodyLines.join("\n");

  if (emailSettings.smtpHost && emailSettings.emailFrom) {
    try {
      const transporter = nodemailer.createTransport({
        host: emailSettings.smtpHost,
        port: emailSettings.smtpPort ?? 587,
        secure: (emailSettings.smtpPort ?? 587) === 465,
        ...(emailSettings.smtpUser && emailSettings.smtpPass
          ? {
              auth: {
                user: emailSettings.smtpUser,
                pass: emailSettings.smtpPass,
              },
            }
          : {}),
      });

      const info = await transporter.sendMail({
        from: emailSettings.emailFrom,
        to: config.email,
        subject,
        text: textBody,
      });

      return {
        ok: true,
        retryable: false,
        providerMessageId: info.messageId,
      };
    } catch (error: unknown) {
      return {
        ok: false,
        retryable: true,
        errorCode: "SMTP_DELIVERY_FAILED",
        errorMessage: error instanceof Error ? error.message : "SMTP send failed",
      };
    }
  }

  if (emailSettings.resendApiKey && emailSettings.emailFrom) {
    try {
      const res = await safePostJson(
        "https://api.resend.com/emails",
        {
          from: emailSettings.emailFrom,
          to: [config.email],
          subject,
          text: textBody,
        },
        {
          headers: {
            authorization: `Bearer ${emailSettings.resendApiKey}`,
          },
          dnsResolver: overrides.dnsResolver,
          allowLoopbackForTests: overrides.allowLoopbackForTests,
        },
      );

      if (res.status >= 200 && res.status < 300) {
        let emailId: string | null = null;
        try {
          const parsed = JSON.parse(res.bodyText) as { id?: string };
          emailId = parsed.id ?? null;
        } catch {
          // Ignore non-JSON body on success.
        }
        return {
          ok: true,
          retryable: false,
          httpStatus: res.status,
          providerMessageId: emailId,
        };
      }

      return classifyHttpFailure(res.status, "Resend API");
    } catch (error: unknown) {
      if (error instanceof SsrfTransportError) {
        return {
          ok: false,
          retryable: error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR",
          errorCode: error.code,
          errorMessage: error.message,
        };
      }
      return {
        ok: false,
        retryable: true,
        errorCode: "EMAIL_SEND_FAILED",
        errorMessage: "Resend API request failed",
      };
    }
  }

  return {
    ok: false,
    retryable: false,
    errorCode: "EMAIL_NOT_CONFIGURED",
    errorMessage: "Configure SMTP_HOST or RESEND_API_KEY and EMAIL_FROM to send email alerts",
  };
}

export async function deliverWebPushNotification(
  rawConfig: unknown,
  message: DispatchMessage,
  overrides: TransportTestOverrides = {},
): Promise<ProviderDeliveryOutcome> {
  const pushSettings = overrides.webPush ?? {};
  if (!pushSettings.vapidPublicKey || !pushSettings.vapidPrivateKey || !pushSettings.vapidSubject) {
    return {
      ok: false,
      retryable: false,
      errorCode: "WEB_PUSH_NOT_CONFIGURED",
      errorMessage: "VAPID keys are not configured on this server",
    };
  }

  const config = WebPushChannelConfigSchema.parse(rawConfig);
  const deepLink = buildDeepLinkUrl(overrides.appBaseUrl, message.deepLinkPath);

  try {
    setVapidDetails(
      pushSettings.vapidSubject,
      pushSettings.vapidPublicKey,
      pushSettings.vapidPrivateKey,
    );

    const res = await sendNotification(
      {
        endpoint: config.endpoint,
        keys: config.keys,
      },
      JSON.stringify({
        title: `WatchWeft: ${message.monitorName}`,
        body: message.summary,
        url: deepLink,
        eventId: message.eventId,
      }),
    );

    return {
      ok: true,
      retryable: false,
      httpStatus: res.statusCode,
    };
  } catch (error: unknown) {
    const statusCode =
      typeof error === "object" && error !== null && "statusCode" in error
        ? Number((error as { statusCode?: unknown }).statusCode)
        : null;
    if (statusCode !== null && Number.isFinite(statusCode)) {
      return classifyHttpFailure(statusCode, "Web Push service");
    }
    return {
      ok: false,
      retryable: true,
      errorCode: "WEB_PUSH_ERROR",
      errorMessage: error instanceof Error ? error.message : "Web Push delivery failed",
    };
  }
}
