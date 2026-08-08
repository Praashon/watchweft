// SPDX-License-Identifier: Apache-2.0
import { SsrfTransportError } from "./errors.js";

export interface UrlPolicyOptions {
  allowedPorts?: number[];
  requireHttps?: boolean;
}

const DEFAULT_ALLOWED_PORTS = [80, 443];

function hasControlOrWhitespace(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function validateTargetUrl(rawUrl: string, options: UrlPolicyOptions = {}): URL {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 2048 || hasControlOrWhitespace(trimmed)) {
    throw new SsrfTransportError("INVALID_URL", "Target URL is malformed");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SsrfTransportError("INVALID_URL", "Target URL could not be parsed");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfTransportError("DISALLOWED_SCHEME", "Only HTTP and HTTPS URLs are permitted");
  }

  if (options.requireHttps && parsed.protocol !== "https:") {
    throw new SsrfTransportError("DISALLOWED_SCHEME", "HTTPS is required for this destination");
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new SsrfTransportError("CREDENTIALS_IN_URL", "Credentials inside URLs are not permitted");
  }

  if (!parsed.hostname || parsed.hostname.includes("%")) {
    throw new SsrfTransportError("INVALID_URL", "Target URL hostname is invalid");
  }

  const effectivePort =
    parsed.port !== "" ? Number.parseInt(parsed.port, 10) : parsed.protocol === "https:" ? 443 : 80;

  const allowedPorts = options.allowedPorts ?? DEFAULT_ALLOWED_PORTS;
  if (!Number.isInteger(effectivePort) || !allowedPorts.includes(effectivePort)) {
    throw new SsrfTransportError(
      "DISALLOWED_PORT",
      `Port ${String(effectivePort)} is not on the allowlist`,
    );
  }

  return parsed;
}

export function stripBracketsFromIpLiteral(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
}
