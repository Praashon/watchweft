// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { z } from "zod";

export const EncryptedEnvelopeSchema = z.object({
  version: z.string().trim().min(1).max(32),
  iv: z.string().trim().min(16).max(64),
  tag: z.string().trim().min(16).max(64),
  ciphertext: z.string().trim().min(1),
});

export type EncryptedEnvelope = z.infer<typeof EncryptedEnvelopeSchema>;

export class SecretDecryptionError extends Error {
  readonly code = "SECRET_DECRYPTION_FAILED";

  constructor(message = "Failed to decrypt secret payload") {
    super(message);
    this.name = "SecretDecryptionError";
  }
}

export interface EncryptionKeyring {
  primaryVersion: string;
  keys: Map<string, Buffer>;
}

function decodeExact32ByteBase64Key(rawBase64: string, label: string): Buffer {
  const trimmed = rawBase64.trim();
  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length !== 32 || decoded.toString("base64") !== trimmed) {
    throw new Error(`${label} must be a valid base64-encoded 32-byte key`);
  }
  return decoded;
}

export function parseEncryptionKeyring(input: {
  primaryKeyBase64: string;
  primaryVersion?: string;
  previousKeysJson?: string;
}): EncryptionKeyring {
  const primaryVersion = (input.primaryVersion ?? "v1").trim();
  if (!primaryVersion) {
    throw new Error("Primary encryption key version is required");
  }

  const keys = new Map<string, Buffer>();
  keys.set(
    primaryVersion,
    decodeExact32ByteBase64Key(input.primaryKeyBase64, "ENCRYPTION_MASTER_KEY"),
  );

  if (input.previousKeysJson?.trim()) {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(input.previousKeysJson);
    } catch {
      throw new Error("ENCRYPTION_PREVIOUS_KEYS must be valid JSON");
    }
    const previousRecord = z.record(z.string().min(1).max(32), z.string().min(1)).parse(parsedRaw);
    for (const [version, base64Key] of Object.entries(previousRecord)) {
      if (!keys.has(version)) {
        keys.set(
          version,
          decodeExact32ByteBase64Key(base64Key, `ENCRYPTION_PREVIOUS_KEYS[${version}]`),
        );
      }
    }
  }

  return { primaryVersion, keys };
}

export function encryptSecretJson(
  payload: unknown,
  keyring: EncryptionKeyring,
  aad: string,
): EncryptedEnvelope {
  const key = keyring.keys.get(keyring.primaryVersion);
  if (!key) {
    throw new Error(`Missing primary key version ${keyring.primaryVersion}`);
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));

  const serialized = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(serialized, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    version: keyring.primaryVersion,
    iv: iv.toString("base64"),
    tag: authTag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}

export function decryptSecretJson<T>(
  rawEnvelope: unknown,
  keyring: EncryptionKeyring,
  aad: string,
  schema: z.ZodType<T>,
): T {
  const envelopeParsed = EncryptedEnvelopeSchema.safeParse(rawEnvelope);
  if (!envelopeParsed.success) {
    throw new SecretDecryptionError("Invalid encrypted secret envelope shape");
  }

  const envelope = envelopeParsed.data;
  const key = keyring.keys.get(envelope.version);
  if (!key) {
    throw new SecretDecryptionError(`Unknown encryption key version: ${envelope.version}`);
  }

  try {
    const iv = Buffer.from(envelope.iv, "base64");
    const tag = Buffer.from(envelope.tag, "base64");
    const ciphertext = Buffer.from(envelope.ciphertext, "base64");
    if (iv.length !== 12 || tag.length !== 16) {
      throw new SecretDecryptionError("Invalid IV or authentication tag length");
    }

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
      "utf8",
    );
    const parsedJson = JSON.parse(plaintext) as unknown;
    return schema.parse(parsedJson);
  } catch (error: unknown) {
    if (error instanceof SecretDecryptionError) {
      throw error;
    }
    throw new SecretDecryptionError("Secret decryption or authentication verification failed");
  }
}

export function maskSecretValue(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length < 10) {
    return "********";
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

export function maskWebhookUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    const prefix = segments[0] ? `/${segments[0]}` : "";
    return `${url.origin}${prefix}/****`;
  } catch {
    return "https://****/****";
  }
}
