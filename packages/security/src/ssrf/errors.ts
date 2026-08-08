// SPDX-License-Identifier: Apache-2.0
export type SsrfErrorCode =
  | "INVALID_URL"
  | "DISALLOWED_SCHEME"
  | "CREDENTIALS_IN_URL"
  | "DISALLOWED_PORT"
  | "BLOCKED_LOOPBACK"
  | "BLOCKED_PRIVATE_IP"
  | "BLOCKED_LINK_LOCAL_METADATA"
  | "BLOCKED_CGNAT"
  | "BLOCKED_MULTICAST"
  | "BLOCKED_RESERVED"
  | "BLOCKED_NON_PUBLIC_IPV6"
  | "DNS_RESOLUTION_FAILED"
  | "MIXED_DNS_ANSWER"
  | "REDIRECT_LIMIT_EXCEEDED"
  | "INVALID_REDIRECT"
  | "DISALLOWED_MIME_TYPE"
  | "RESPONSE_TOO_LARGE"
  | "REQUEST_TIMEOUT"
  | "NETWORK_ERROR";

export class SsrfTransportError extends Error {
  readonly code: SsrfErrorCode;

  constructor(code: SsrfErrorCode, message: string) {
    super(message);
    this.name = "SsrfTransportError";
    this.code = code;
  }
}
