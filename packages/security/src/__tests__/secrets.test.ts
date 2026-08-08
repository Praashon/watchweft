// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  decryptSecretJson,
  encryptSecretJson,
  maskSecretValue,
  maskWebhookUrl,
  parseEncryptionKeyring,
  SecretDecryptionError,
} from "../crypto/secrets.js";

describe("AES-256-GCM secret encryption, rotation, and masking", () => {
  const keyV1 = crypto.randomBytes(32).toString("base64");
  const keyV2 = crypto.randomBytes(32).toString("base64");
  const schema = z.object({ botToken: z.string(), chatId: z.string() });

  it("encrypts and decrypts payloads with AAD binding and rejects tampered tags/AAD", () => {
    const keyring = parseEncryptionKeyring({ primaryKeyBase64: keyV1, primaryVersion: "v1" });
    const envelope = encryptSecretJson(
      { botToken: "123:abc", chatId: "999" },
      keyring,
      "channel:1",
    );

    expect(envelope.version).toBe("v1");
    expect(JSON.stringify(envelope)).not.toContain("123:abc");

    const decrypted = decryptSecretJson(envelope, keyring, "channel:1", schema);
    expect(decrypted).toEqual({ botToken: "123:abc", chatId: "999" });

    // Wrong AAD (e.g. swapping envelope across channels/tenants) must fail closed.
    expect(() => decryptSecretJson(envelope, keyring, "channel:2", schema)).toThrow(
      SecretDecryptionError,
    );

    // Tampered auth tag must fail closed.
    const badTag = Buffer.from(envelope.tag, "base64");
    badTag[0] = (badTag[0] ?? 0) ^ 0xff;
    expect(() =>
      decryptSecretJson(
        { ...envelope, tag: badTag.toString("base64") },
        keyring,
        "channel:1",
        schema,
      ),
    ).toThrow(SecretDecryptionError);
  });

  it("supports key rotation while decrypting older versions and masks URLs/tokens", () => {
    const keyringV1 = parseEncryptionKeyring({ primaryKeyBase64: keyV1, primaryVersion: "v1" });
    const oldEnvelope = encryptSecretJson({ botToken: "old-secret", chatId: "1" }, keyringV1, "c1");

    const keyringV2 = parseEncryptionKeyring({
      primaryKeyBase64: keyV2,
      primaryVersion: "v2",
      previousKeysJson: JSON.stringify({ v1: keyV1 }),
    });
    expect(decryptSecretJson(oldEnvelope, keyringV2, "c1", schema)).toEqual({
      botToken: "old-secret",
      chatId: "1",
    });

    const newEnvelope = encryptSecretJson({ botToken: "new-secret", chatId: "1" }, keyringV2, "c1");
    expect(newEnvelope.version).toBe("v2");

    expect(maskSecretValue("whsec_abcdef123456")).toBe("whse****3456");
    expect(maskWebhookUrl("https://discord.com/api/webhooks/12345/secret-token")).toBe(
      "https://discord.com/api/****",
    );
  });
});
