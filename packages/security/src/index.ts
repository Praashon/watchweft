// SPDX-License-Identifier: Apache-2.0
export {
  decryptSecretJson,
  EncryptedEnvelopeSchema,
  encryptSecretJson,
  maskSecretValue,
  maskWebhookUrl,
  parseEncryptionKeyring,
  SecretDecryptionError,
  type EncryptedEnvelope,
  type EncryptionKeyring,
} from "./crypto/secrets.js";
export {
  signWorkerRequest,
  verifyWorkerRequest,
  type SignWorkerRequestInput,
  type SignedWorkerHeaders,
} from "./crypto/worker-hmac.js";
export { buildIsolatedPreviewDocument, generatePreviewNonce } from "./preview/document.js";
export {
  PREVIEW_MESSAGE_MAX_BYTES,
  PreviewElementSelectedMessageSchema,
  PreviewNonceSchema,
  PreviewPostMessageSchema,
  PreviewReadyMessageSchema,
  validatePreviewPostMessage,
  type PreviewPostMessage,
  type ValidatePreviewMessageResult,
} from "./preview/postmessage.js";
export { sanitizePreviewHtml } from "./sanitizer/html-sanitizer.js";
export { SsrfTransportError, type SsrfErrorCode } from "./ssrf/errors.js";
export {
  classifyIpAddress,
  isValidIpLiteral,
  type IpClassificationResult,
} from "./ssrf/ip-classifier.js";
export {
  safeFetch,
  safePostJson,
  type DnsAddressRecord,
  type DnsResolver,
  type SafeFetchOptions,
  type SafeFetchResponse,
  type SafePostOptions,
  type SafePostResponse,
} from "./ssrf/safe-transport.js";
export {
  stripBracketsFromIpLiteral,
  validateTargetUrl,
  type UrlPolicyOptions,
} from "./ssrf/url-policy.js";
