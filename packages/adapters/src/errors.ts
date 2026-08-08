// SPDX-License-Identifier: Apache-2.0
export type CaptureErrorCode =
  | "SSRF_BLOCKED"
  | "ACCESS_DENIED"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "BLOCKED_BY_TARGET"
  | "SELECTOR_NOT_FOUND"
  | "SELECTOR_AMBIGUOUS"
  | "INVALID_SELECTOR"
  | "BROWSER_ISOLATION_UNAVAILABLE"
  | "PARSE_UNSUPPORTED"
  | "UPSTREAM_SERVER_ERROR"
  | "TRANSPORT_ERROR";

export class CaptureFailureError extends Error {
  readonly code: CaptureErrorCode;
  readonly retryable: boolean;
  readonly httpStatus: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(params: {
    code: CaptureErrorCode;
    message: string;
    retryable: boolean;
    httpStatus?: number | null;
    retryAfterSeconds?: number | null;
  }) {
    super(params.message);
    this.name = "CaptureFailureError";
    this.code = params.code;
    this.retryable = params.retryable;
    this.httpStatus = params.httpStatus ?? null;
    this.retryAfterSeconds = params.retryAfterSeconds ?? null;
  }
}
