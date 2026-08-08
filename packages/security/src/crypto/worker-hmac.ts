// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";

export interface SignWorkerRequestInput {
  secret: string;
  timestampSec: number;
  method: string;
  path: string;
  body: string;
}

export interface SignedWorkerHeaders {
  "x-watchweft-timestamp": string;
  "x-watchweft-signature": string;
}

function computeWorkerHmacHex(input: SignWorkerRequestInput): string {
  const canonical = `${input.timestampSec}\n${input.method.toUpperCase()}\n${input.path}\n${input.body}`;
  return crypto.createHmac("sha256", input.secret).update(canonical, "utf8").digest("hex");
}

export function signWorkerRequest(input: SignWorkerRequestInput): SignedWorkerHeaders {
  const signatureHex = computeWorkerHmacHex(input);
  return {
    "x-watchweft-timestamp": String(input.timestampSec),
    "x-watchweft-signature": `v1=${signatureHex}`,
  };
}

export function verifyWorkerRequest(input: {
  secret: string;
  signatureHeader: string | null | undefined;
  timestampHeader: string | null | undefined;
  method: string;
  path: string;
  body: string;
  nowSec?: number;
  maxSkewSeconds?: number;
}): boolean {
  if (!input.secret || input.secret.length < 16) {
    return false;
  }

  const tsRaw = input.timestampHeader?.trim();
  const sigRaw = input.signatureHeader?.trim();
  if (!tsRaw || !sigRaw || !sigRaw.startsWith("v1=")) {
    return false;
  }

  if (!/^\d+$/.test(tsRaw)) {
    return false;
  }
  const timestampSec = Number.parseInt(tsRaw, 10);
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const maxSkewSeconds = input.maxSkewSeconds ?? 60;

  if (!Number.isFinite(timestampSec) || Math.abs(nowSec - timestampSec) > maxSkewSeconds) {
    return false;
  }

  const providedHex = sigRaw.slice(3).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedHex)) {
    return false;
  }

  const expectedHex = computeWorkerHmacHex({
    secret: input.secret,
    timestampSec,
    method: input.method,
    path: input.path,
    body: input.body,
  });

  return crypto.timingSafeEqual(Buffer.from(providedHex, "hex"), Buffer.from(expectedHex, "hex"));
}
