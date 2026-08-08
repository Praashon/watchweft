// SPDX-License-Identifier: Apache-2.0
import type { DnsResolver } from "@watchweft/security";
import type { NotificationOutboxPayload } from "@watchweft/db";

export interface ProviderDeliveryOutcome {
  ok: boolean;
  retryable: boolean;
  providerMessageId?: string | null;
  httpStatus?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface EmailProviderSettings {
  resendApiKey?: string;
  emailFrom?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
}

export interface WebPushSettings {
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
}

export interface TransportTestOverrides {
  dnsResolver?: DnsResolver;
  allowLoopbackForTests?: boolean;
  appBaseUrl?: string;
  email?: EmailProviderSettings;
  webPush?: WebPushSettings;
}

export type DispatchMessage = NotificationOutboxPayload;

export function buildDeepLinkUrl(appBaseUrl: string | undefined, deepLinkPath: string): string {
  const base = (appBaseUrl ?? "http://127.0.0.1:3000").replace(/\/$/, "");
  const normalizedPath = deepLinkPath.startsWith("/") ? deepLinkPath : `/${deepLinkPath}`;
  return `${base}${normalizedPath}`;
}

export function classifyHttpFailure(status: number, contextLabel: string): ProviderDeliveryOutcome {
  const retryable = status === 429 || status >= 500;
  return {
    ok: false,
    retryable,
    httpStatus: status,
    errorCode: retryable ? "UPSTREAM_RETRYABLE_HTTP" : "UPSTREAM_REJECTED_HTTP",
    errorMessage: `${contextLabel} returned HTTP ${status}`,
  };
}
