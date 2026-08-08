// SPDX-License-Identifier: Apache-2.0
import dns from "node:dns";
import type { TcpNetConnectOpts } from "node:net";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import { Agent, request as undiciRequest } from "undici";
import { SsrfTransportError, type SsrfErrorCode } from "./errors.js";
import { classifyIpAddress, isValidIpLiteral } from "./ip-classifier.js";
import { stripBracketsFromIpLiteral, validateTargetUrl } from "./url-policy.js";

export interface DnsAddressRecord {
  address: string;
  family: 4 | 6;
}

export type DnsResolver = (hostname: string) => Promise<DnsAddressRecord[]>;

export interface SafeFetchOptions {
  method?: "GET" | "HEAD";
  headers?: Record<string, string>;
  allowedPorts?: number[];
  allowedMimeTypes?: string[];
  maxRedirects?: number;
  maxResponseBytes?: number;
  maxDurationMs?: number;
  connectTimeoutMs?: number;
  requireHttps?: boolean;
  signal?: AbortSignal;
  dnsResolver?: DnsResolver;
  /**
   * Strictly for local loopback test fixtures in automated test suites.
   * Private RFC1918 and link-local/metadata ranges remain blocked even when enabled.
   */
  allowLoopbackForTests?: boolean;
}

export interface SafeFetchResponse {
  finalUrl: URL;
  status: number;
  headers: Record<string, string>;
  contentType: string;
  bodyText: string;
  byteLength: number;
  redirectCount: number;
}

const DEFAULT_USER_AGENT =
  "WatchWeft/0.1 (+https://github.com/watchweft/watchweft; public-monitor)";
const DEFAULT_ALLOWED_MIME_TYPES = ["text/html", "application/xhtml+xml", "text/plain"];
const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_DURATION_MS = 15000;
const DEFAULT_CONNECT_TIMEOUT_MS = 5000;
const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

const defaultDnsResolver: DnsResolver = async (hostname: string): Promise<DnsAddressRecord[]> => {
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
};

function selectValidatedAddress(
  hostname: string,
  records: DnsAddressRecord[],
  allowLoopbackForTests: boolean,
): DnsAddressRecord {
  if (records.length === 0) {
    throw new SsrfTransportError(
      "DNS_RESOLUTION_FAILED",
      `No DNS answers returned for ${hostname}`,
    );
  }

  let firstFailure: SsrfErrorCode | null = null;
  let validCount = 0;

  for (const record of records) {
    const classification = classifyIpAddress(record.address);
    const permittedLoopback =
      allowLoopbackForTests && classification.reasonCode === "BLOCKED_LOOPBACK";

    if (classification.allowed || permittedLoopback) {
      validCount += 1;
    } else if (!firstFailure && classification.reasonCode !== "PUBLIC_UNICAST") {
      firstFailure = classification.reasonCode;
    }
  }

  if (firstFailure) {
    if (validCount > 0) {
      throw new SsrfTransportError(
        "MIXED_DNS_ANSWER",
        "Target host returned both public and non-public IP addresses",
      );
    }
    throw new SsrfTransportError(
      firstFailure,
      "Target host resolved to a restricted or non-public IP range",
    );
  }

  const chosen = records[0];
  if (!chosen) {
    throw new SsrfTransportError("DNS_RESOLUTION_FAILED", "No valid DNS record selected");
  }
  return chosen;
}

async function resolveAndValidateHost(
  url: URL,
  dnsResolver: DnsResolver,
  allowLoopbackForTests: boolean,
): Promise<DnsAddressRecord> {
  const bareHost = stripBracketsFromIpLiteral(url.hostname);

  // If the hostname itself is an IP literal, validate it without querying DNS.
  if (isValidIpLiteral(bareHost)) {
    const directCheck = classifyIpAddress(bareHost);
    return selectValidatedAddress(
      bareHost,
      [{ address: directCheck.normalizedIp, family: directCheck.family }],
      allowLoopbackForTests,
    );
  }

  let records: DnsAddressRecord[];
  try {
    records = await dnsResolver(bareHost);
  } catch {
    throw new SsrfTransportError("DNS_RESOLUTION_FAILED", "Unable to resolve target hostname");
  }

  return selectValidatedAddress(bareHost, records, allowLoopbackForTests);
}

function createPinnedLookup(
  expectedHost: string,
  pinnedAddress: DnsAddressRecord,
): NonNullable<TcpNetConnectOpts["lookup"]> {
  const expectedLower = stripBracketsFromIpLiteral(expectedHost).toLowerCase();

  return (hostname, options, callback) => {
    const requested = stripBracketsFromIpLiteral(hostname).toLowerCase();
    if (requested !== expectedLower) {
      callback(new SsrfTransportError("INVALID_URL", "Pinned hostname mismatch"), "", 4);
      return;
    }

    if (options && typeof options === "object" && "all" in options && options.all) {
      callback(null, [{ address: pinnedAddress.address, family: pinnedAddress.family }]);
      return;
    }

    callback(null, pinnedAddress.address, pinnedAddress.family);
  };
}

function normalizeHeaders(
  raw: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      normalized[key.toLowerCase()] = value;
    } else if (Array.isArray(value) && value.length > 0) {
      normalized[key.toLowerCase()] = value.join(", ");
    }
  }
  return normalized;
}

function extractMimeType(contentTypeHeader: string | undefined): string {
  if (!contentTypeHeader) {
    return "";
  }
  return contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
}

function createByteLimitTransform(maxBytes: number, errorMessage: string): Transform {
  let receivedBytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      receivedBytes += chunk.byteLength;
      if (receivedBytes > maxBytes) {
        callback(new SsrfTransportError("RESPONSE_TOO_LARGE", errorMessage));
        return;
      }
      callback(null, chunk);
    },
  });
}

async function readBoundedBody(
  bodyStream: NodeJS.ReadableStream,
  contentEncoding: string | undefined,
  maxResponseBytes: number,
): Promise<{ text: string; byteLength: number }> {
  const encoding = (contentEncoding ?? "").trim().toLowerCase();
  const wireCap = Math.max(maxResponseBytes * 2, maxResponseBytes + 65536);
  const compressedLimiter = createByteLimitTransform(
    wireCap,
    "Compressed response exceeded byte cap",
  );
  const decompressedLimiter = createByteLimitTransform(
    maxResponseBytes,
    "Response body exceeded maximum allowed size",
  );

  const chunks: Buffer[] = [];
  const collector = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk);
      callback();
    },
  });

  const stages: NodeJS.ReadWriteStream[] = [compressedLimiter];
  if (encoding === "gzip" || encoding === "x-gzip") {
    stages.push(zlib.createGunzip());
  } else if (encoding === "deflate") {
    stages.push(zlib.createInflate());
  } else if (encoding === "br") {
    stages.push(zlib.createBrotliDecompress());
  } else if (encoding !== "" && encoding !== "identity") {
    throw new SsrfTransportError(
      "DISALLOWED_MIME_TYPE",
      `Unsupported content encoding: ${encoding}`,
    );
  }
  stages.push(decompressedLimiter, collector);

  try {
    await pipeline([bodyStream, ...stages]);
  } catch (error: unknown) {
    if (error instanceof SsrfTransportError) {
      throw error;
    }
    throw new SsrfTransportError("NETWORK_ERROR", "Failed while reading response stream");
  }

  const combined = Buffer.concat(chunks);
  return {
    text: combined.toString("utf8"),
    byteLength: combined.byteLength,
  };
}

function buildSanitizedRequestHeaders(
  customHeaders?: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {
    "user-agent": DEFAULT_USER_AGENT,
    accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
    "accept-encoding": "gzip, deflate, br",
  };

  if (customHeaders) {
    for (const [key, value] of Object.entries(customHeaders)) {
      const lower = key.toLowerCase();
      if (lower === "cookie" || lower === "authorization" || lower === "host") {
        continue;
      }
      result[lower] = value;
    }
  }

  return result;
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResponse> {
  const method = options.method ?? "GET";
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const allowedMimeTypes = (options.allowedMimeTypes ?? DEFAULT_ALLOWED_MIME_TYPES).map((mime) =>
    mime.toLowerCase(),
  );
  const dnsResolver = options.dnsResolver ?? defaultDnsResolver;
  const allowLoopbackForTests = options.allowLoopbackForTests === true;

  const totalController = new AbortController();
  const timeoutHandle = setTimeout(() => {
    totalController.abort(
      new SsrfTransportError("REQUEST_TIMEOUT", "Request exceeded time budget"),
    );
  }, maxDurationMs);

  const onExternalAbort = () => {
    totalController.abort(options.signal?.reason);
  };
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timeoutHandle);
      throw new SsrfTransportError("REQUEST_TIMEOUT", "Request was aborted");
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    let currentUrl = validateTargetUrl(rawUrl, {
      allowedPorts: options.allowedPorts,
      requireHttps: options.requireHttps,
    });
    let redirectCount = 0;

    while (true) {
      const pinnedAddress = await resolveAndValidateHost(
        currentUrl,
        dnsResolver,
        allowLoopbackForTests,
      );

      const agent = new Agent({
        allowH2: false,
        autoSelectFamily: false,
        connectTimeout: connectTimeoutMs,
        headersTimeout: maxDurationMs,
        bodyTimeout: maxDurationMs,
        connect: {
          lookup: createPinnedLookup(currentUrl.hostname, pinnedAddress),
        },
      });

      try {
        const response = await undiciRequest(currentUrl, {
          dispatcher: agent,
          method,
          headers: buildSanitizedRequestHeaders(options.headers),
          signal: totalController.signal,
        });

        const responseHeaders = normalizeHeaders(response.headers);

        if (REDIRECT_STATUS_CODES.has(response.statusCode)) {
          await response.body.dump().catch(() => undefined);

          if (redirectCount >= maxRedirects) {
            throw new SsrfTransportError(
              "REDIRECT_LIMIT_EXCEEDED",
              `Exceeded maximum redirect limit (${maxRedirects})`,
            );
          }

          const locationHeader = responseHeaders.location;
          if (!locationHeader) {
            throw new SsrfTransportError(
              "INVALID_REDIRECT",
              "Redirect response is missing Location header",
            );
          }

          let resolvedRedirect: string;
          try {
            resolvedRedirect = new URL(locationHeader, currentUrl).toString();
          } catch {
            throw new SsrfTransportError(
              "INVALID_REDIRECT",
              "Redirect Location header is malformed",
            );
          }

          currentUrl = validateTargetUrl(resolvedRedirect, {
            allowedPorts: options.allowedPorts,
            requireHttps: options.requireHttps,
          });
          redirectCount += 1;
          continue;
        }

        const contentType = extractMimeType(responseHeaders["content-type"]);
        if (response.statusCode === 204 || response.statusCode === 304) {
          await response.body.dump().catch(() => undefined);
          return {
            finalUrl: currentUrl,
            status: response.statusCode,
            headers: responseHeaders,
            contentType,
            bodyText: "",
            byteLength: 0,
            redirectCount,
          };
        }

        const isAllowedErrorStatus = response.statusCode >= 400;
        if (
          !isAllowedErrorStatus &&
          allowedMimeTypes.length > 0 &&
          (!contentType || !allowedMimeTypes.includes(contentType))
        ) {
          await response.body.dump().catch(() => undefined);
          throw new SsrfTransportError(
            "DISALLOWED_MIME_TYPE",
            `Disallowed response MIME type: ${contentType || "unknown"}`,
          );
        }

        if (method === "HEAD") {
          await response.body.dump().catch(() => undefined);
          return {
            finalUrl: currentUrl,
            status: response.statusCode,
            headers: responseHeaders,
            contentType,
            bodyText: "",
            byteLength: 0,
            redirectCount,
          };
        }

        const { text, byteLength } = await readBoundedBody(
          response.body,
          responseHeaders["content-encoding"],
          maxResponseBytes,
        );

        return {
          finalUrl: currentUrl,
          status: response.statusCode,
          headers: responseHeaders,
          contentType,
          bodyText: text,
          byteLength,
          redirectCount,
        };
      } catch (error: unknown) {
        if (error instanceof SsrfTransportError) {
          throw error;
        }
        if (totalController.signal.aborted) {
          const reason = totalController.signal.reason;
          if (reason instanceof SsrfTransportError) {
            throw reason;
          }
          throw new SsrfTransportError("REQUEST_TIMEOUT", "Outbound request timed out");
        }
        throw new SsrfTransportError("NETWORK_ERROR", "Outbound request failed");
      } finally {
        await agent.close().catch(() => undefined);
      }
    }
  } finally {
    clearTimeout(timeoutHandle);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export interface SafePostOptions {
  headers?: Record<string, string>;
  allowedPorts?: number[];
  maxResponseBytes?: number;
  maxDurationMs?: number;
  connectTimeoutMs?: number;
  requireHttps?: boolean;
  signal?: AbortSignal;
  dnsResolver?: DnsResolver;
  allowLoopbackForTests?: boolean;
}

export interface SafePostResponse {
  finalUrl: URL;
  status: number;
  headers: Record<string, string>;
  contentType: string;
  bodyText: string;
  byteLength: number;
}

/**
 * SSRF-hardened JSON POST transport for outbound notifications and webhooks.
 * Enforces connection-time DNS pinning, HTTPS by default, and zero redirects.
 */
export async function safePostJson(
  rawUrl: string,
  body: string | Record<string, unknown>,
  options: SafePostOptions = {},
): Promise<SafePostResponse> {
  const maxResponseBytes = options.maxResponseBytes ?? 65536;
  const maxDurationMs = options.maxDurationMs ?? 10000;
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const dnsResolver = options.dnsResolver ?? defaultDnsResolver;
  const allowLoopbackForTests = options.allowLoopbackForTests === true;
  const requireHttps = options.requireHttps ?? !allowLoopbackForTests;

  const totalController = new AbortController();
  const timeoutHandle = setTimeout(() => {
    totalController.abort(
      new SsrfTransportError("REQUEST_TIMEOUT", "Notification delivery request timed out"),
    );
  }, maxDurationMs);

  const onExternalAbort = () => {
    totalController.abort(options.signal?.reason);
  };
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timeoutHandle);
      throw new SsrfTransportError("REQUEST_TIMEOUT", "Request was aborted");
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const targetUrl = validateTargetUrl(rawUrl, {
      allowedPorts: options.allowedPorts,
      requireHttps,
    });
    const pinnedAddress = await resolveAndValidateHost(
      targetUrl,
      dnsResolver,
      allowLoopbackForTests,
    );

    const requestHeaders: Record<string, string> = {
      "user-agent": DEFAULT_USER_AGENT,
      "content-type": "application/json; charset=utf-8",
      accept: "application/json, text/plain, */*;q=0.1",
      "accept-encoding": "gzip, deflate, br",
    };

    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        const lower = key.toLowerCase();
        if (lower === "cookie" || lower === "host") {
          continue;
        }
        requestHeaders[lower] = value;
      }
    }

    const serializedBody = typeof body === "string" ? body : JSON.stringify(body);
    const agent = new Agent({
      allowH2: false,
      autoSelectFamily: false,
      connectTimeout: connectTimeoutMs,
      headersTimeout: maxDurationMs,
      bodyTimeout: maxDurationMs,
      connect: {
        lookup: createPinnedLookup(targetUrl.hostname, pinnedAddress),
      },
    });

    try {
      const response = await undiciRequest(targetUrl, {
        dispatcher: agent,
        method: "POST",
        headers: requestHeaders,
        body: serializedBody,
        signal: totalController.signal,
      });

      const responseHeaders = normalizeHeaders(response.headers);
      if (REDIRECT_STATUS_CODES.has(response.statusCode)) {
        await response.body.dump().catch(() => undefined);
        throw new SsrfTransportError(
          "REDIRECT_LIMIT_EXCEEDED",
          "Outbound webhook redirects are disabled",
        );
      }

      const contentType = extractMimeType(responseHeaders["content-type"]);
      const { text, byteLength } = await readBoundedBody(
        response.body,
        responseHeaders["content-encoding"],
        maxResponseBytes,
      );

      return {
        finalUrl: targetUrl,
        status: response.statusCode,
        headers: responseHeaders,
        contentType,
        bodyText: text,
        byteLength,
      };
    } catch (error: unknown) {
      if (error instanceof SsrfTransportError) {
        throw error;
      }
      if (totalController.signal.aborted) {
        const reason = totalController.signal.reason;
        if (reason instanceof SsrfTransportError) {
          throw reason;
        }
        throw new SsrfTransportError("REQUEST_TIMEOUT", "Notification delivery request timed out");
      }
      throw new SsrfTransportError("NETWORK_ERROR", "Notification delivery request failed");
    } finally {
      await agent.close().catch(() => undefined);
    }
  } finally {
    clearTimeout(timeoutHandle);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}
