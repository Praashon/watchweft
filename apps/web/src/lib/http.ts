// SPDX-License-Identifier: Apache-2.0
import {
  AccountDeletedError,
  ChannelNotFoundError,
  MonitorNotFoundError,
  MonitorQuotaExceededError,
  RuleNotFoundError,
  RuleQuotaExceededError,
} from "@watchweft/db";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { UnauthenticatedError } from "./auth/types";
import { parseWebEnv } from "./env";

export class PayloadTooLargeError extends Error {
  readonly code = "PAYLOAD_TOO_LARGE";

  constructor(maxBytes: number) {
    super(`Request body exceeds ${maxBytes} byte limit`);
    this.name = "PayloadTooLargeError";
  }
}

export class InvalidJsonError extends Error {
  readonly code = "INVALID_JSON";

  constructor() {
    super("Request body must be valid JSON");
    this.name = "InvalidJsonError";
  }
}

export class CsrfOriginError extends Error {
  readonly code = "INVALID_ORIGIN";

  constructor() {
    super("Cross-origin state-changing requests are not permitted");
    this.name = "CsrfOriginError";
  }
}

export class RateLimitExceededError extends Error {
  readonly code = "RATE_LIMIT_EXCEEDED";
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.name = "RateLimitExceededError";
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

export class PreviewTargetError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = "PreviewTargetError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export async function readBoundedJsonBody(request: Request, maxBytes = 16384): Promise<unknown> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredSize = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new PayloadTooLargeError(maxBytes);
  }

  if (rawText.trim().length === 0) {
    throw new InvalidJsonError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new InvalidJsonError();
  }
}

export function assertSameOriginRequest(request: Request): void {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    throw new CsrfOriginError();
  }

  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    return;
  }

  let requestOrigin: string;
  try {
    requestOrigin = new URL(originHeader).origin;
  } catch {
    throw new CsrfOriginError();
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    // Ignore malformed synthetic request URLs.
  }

  const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (hostHeader) {
    const proto =
      request.headers.get("x-forwarded-proto") ??
      (request.url.startsWith("https://") ? "https" : "http");
    try {
      allowedOrigins.add(new URL(`${proto}://${hostHeader}`).origin);
    } catch {
      // Ignore malformed host header.
    }
  }

  try {
    const env = parseWebEnv();
    allowedOrigins.add(new URL(env.APP_BASE_URL).origin);
  } catch {
    // Ignore invalid APP_BASE_URL during partial test configs.
  }

  if (!allowedOrigins.has(requestOrigin)) {
    throw new CsrfOriginError();
  }
}

export function toApiErrorResponse(error: unknown): NextResponse {
  if (error instanceof UnauthenticatedError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 401 },
    );
  }

  if (error instanceof CsrfOriginError || error instanceof AccountDeletedError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 403 },
    );
  }

  if (
    error instanceof MonitorNotFoundError ||
    error instanceof RuleNotFoundError ||
    error instanceof ChannelNotFoundError
  ) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 404 },
    );
  }

  if (error instanceof MonitorQuotaExceededError || error instanceof RuleQuotaExceededError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 409 },
    );
  }

  if (error instanceof PreviewTargetError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: error.httpStatus },
    );
  }

  if (error instanceof RateLimitExceededError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          retryAfterSeconds: error.retryAfterSeconds,
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(error.retryAfterSeconds),
        },
      },
    );
  }

  if (error instanceof PayloadTooLargeError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 413 },
    );
  }

  if (error instanceof InvalidJsonError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 400 },
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Input validation failed",
          issues: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      { status: 400 },
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred",
      },
    },
    { status: 500 },
  );
}
