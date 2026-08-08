// SPDX-License-Identifier: Apache-2.0
import { SelectorIdentitySchema } from "@watchweft/core";
import { z } from "zod";

export const PREVIEW_MESSAGE_MAX_BYTES = 16384;

export const PreviewNonceSchema = z
  .string()
  .regex(/^[a-f0-9]{32,128}$/, "Preview nonce must be a lowercase hex string");

export const PreviewReadyMessageSchema = z.object({
  type: z.literal("WATCHWEFT_PREVIEW_READY"),
  nonce: PreviewNonceSchema,
});

export const PreviewElementSelectedMessageSchema = z.object({
  type: z.literal("WATCHWEFT_ELEMENT_SELECTED"),
  nonce: PreviewNonceSchema,
  selectorIdentity: SelectorIdentitySchema,
  textSample: z.string().trim().max(2000),
  matchCount: z.number().int().min(1).max(1000),
});

export const PreviewPostMessageSchema = z.discriminatedUnion("type", [
  PreviewReadyMessageSchema,
  PreviewElementSelectedMessageSchema,
]);

export type PreviewPostMessage = z.infer<typeof PreviewPostMessageSchema>;

function timingSafeNonceEquals(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  if (bytesA.length !== bytesB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export type ValidatePreviewMessageResult =
  | { ok: true; message: PreviewPostMessage }
  | {
      ok: false;
      reason: "SOURCE_MISMATCH" | "PAYLOAD_TOO_LARGE" | "INVALID_SCHEMA" | "NONCE_MISMATCH";
    };

/**
 * Validates postMessage events sent from the sandboxed preview iframe.
 * Never trusts `origin === "null"` as authentication; verifies exact window
 * source identity, payload byte size, strict schema, and random nonce.
 */
export function validatePreviewPostMessage(input: {
  eventSource: unknown;
  expectedWindow: unknown;
  expectedNonce: string;
  rawData: unknown;
}): ValidatePreviewMessageResult {
  if (!input.expectedWindow || input.eventSource !== input.expectedWindow) {
    return { ok: false, reason: "SOURCE_MISMATCH" };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(input.rawData) ?? "";
  } catch {
    return { ok: false, reason: "INVALID_SCHEMA" };
  }

  if (new TextEncoder().encode(serialized).byteLength > PREVIEW_MESSAGE_MAX_BYTES) {
    return { ok: false, reason: "PAYLOAD_TOO_LARGE" };
  }

  const parsed = PreviewPostMessageSchema.safeParse(input.rawData);
  if (!parsed.success) {
    return { ok: false, reason: "INVALID_SCHEMA" };
  }

  if (!timingSafeNonceEquals(parsed.data.nonce, input.expectedNonce)) {
    return { ok: false, reason: "NONCE_MISMATCH" };
  }

  return { ok: true, message: parsed.data };
}
