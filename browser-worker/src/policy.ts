// SPDX-License-Identifier: Apache-2.0
import {
  classifyIpAddress,
  isValidIpLiteral,
  stripBracketsFromIpLiteral,
} from "@watchweft/security";
import { z } from "zod";

export const BrowserWorkerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  BROWSER_WORKER_HOST: z.string().trim().min(1).default("127.0.0.1"),
  BROWSER_WORKER_PORT: z.coerce.number().int().min(1).max(65535).default(4020),
  CAPTURE_EGRESS_PROXY_URL: z.string().trim().optional(),
  WORKER_SIGNING_SECRET: z.string().trim().min(16).optional(),
  CHROMIUM_EXECUTABLE_PATH: z.string().trim().optional(),
  MAX_CAPTURE_DURATION_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
});

export type BrowserWorkerEnv = z.infer<typeof BrowserWorkerEnvSchema>;

export function parseBrowserWorkerEnv(
  source: Record<string, string | undefined> = process.env,
): BrowserWorkerEnv {
  return BrowserWorkerEnvSchema.parse({
    NODE_ENV: source.NODE_ENV || undefined,
    BROWSER_WORKER_HOST: source.BROWSER_WORKER_HOST || undefined,
    BROWSER_WORKER_PORT: source.BROWSER_WORKER_PORT || undefined,
    CAPTURE_EGRESS_PROXY_URL: source.CAPTURE_EGRESS_PROXY_URL || undefined,
    WORKER_SIGNING_SECRET: source.WORKER_SIGNING_SECRET || undefined,
    CHROMIUM_EXECUTABLE_PATH: source.CHROMIUM_EXECUTABLE_PATH || undefined,
    MAX_CAPTURE_DURATION_MS: source.MAX_CAPTURE_DURATION_MS || undefined,
  });
}

export function isBrowserIsolationConfigured(
  env: Pick<BrowserWorkerEnv, "CAPTURE_EGRESS_PROXY_URL">,
): boolean {
  const raw = env.CAPTURE_EGRESS_PROXY_URL?.trim();
  if (!raw) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

const BLOCKED_RESOURCE_TYPES = new Set(["websocket", "eventsource", "media", "font"]);

export function evaluateBrowserRequestPolicy(
  rawUrl: string,
  resourceType: string,
): { allowed: boolean; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: "MALFORMED_URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { allowed: false, reason: `UNSAFE_SCHEME:${parsed.protocol}` };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return { allowed: false, reason: "EMBEDDED_CREDENTIALS" };
  }

  const host = stripBracketsFromIpLiteral(parsed.hostname);
  if (isValidIpLiteral(host)) {
    const classified = classifyIpAddress(host);
    if (!classified.allowed) {
      return { allowed: false, reason: classified.reasonCode };
    }
  }

  if (BLOCKED_RESOURCE_TYPES.has(resourceType.toLowerCase())) {
    return { allowed: false, reason: `BLOCKED_RESOURCE_TYPE:${resourceType}` };
  }

  return { allowed: true, reason: "OK" };
}
